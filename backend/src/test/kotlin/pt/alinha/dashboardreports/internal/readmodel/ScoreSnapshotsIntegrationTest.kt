package pt.alinha.dashboardreports.internal.readmodel

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.context.ApplicationEventPublisher
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.transaction.support.TransactionTemplate
import pt.alinha.assessment.events.ComplianceStateChanged
import pt.alinha.assessment.events.RoadmapValidated
import pt.alinha.core.tenant.TenantContext
import pt.alinha.dashboardreports.internal.history.ScoreSnapshots
import pt.alinha.pluginapi.TenantId
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.util.UUID

private val T0: Instant = Instant.parse("2026-10-01T10:00:00Z")
private val TODAY: LocalDate = LocalDate.parse("2026-12-11")

@SpringBootTest(classes = [ReadModelTestApplication::class], webEnvironment = SpringBootTest.WebEnvironment.NONE)
class ScoreSnapshotsIntegrationTest {
    companion object {
        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) = ReadModelDatabase.register(registry)
    }

    @Autowired private lateinit var snapshots: ScoreSnapshots
    @Autowired private lateinit var projector: ReadModelProjector
    @Autowired private lateinit var publisher: ApplicationEventPublisher
    @Autowired private lateinit var tenants: TenantContext
    @Autowired private lateinit var tx: TransactionTemplate

    private val tenant = TenantId(UUID.randomUUID())

    private fun deliver(vararg events: ProjectionEvent, as_: TenantId = tenant) =
        tenants.runAs(as_) { tx.executeWithoutResult { events.forEach(projector::apply) } }

    /** A validated evaluation of nis2-qnrcs with this coverage; each call is a newer assessment. */
    private fun approve(coverage: Double, at: Instant, as_: TenantId = tenant, validate: Boolean = true): UUID {
        val assessment = UUID.randomUUID()
        val events = buildList<ProjectionEvent> {
            add(AssessmentWasEvaluated(as_, assessment, "nis2-qnrcs", 1, at, coverage = coverage, openGaps = 3))
            if (validate) add(RoadmapWasValidated(as_, assessment, "sub-marta", at.plusSeconds(60)))
        }
        deliver(*events.toTypedArray(), as_ = as_)
        return assessment
    }

    private fun record(day: LocalDate, as_: TenantId = tenant) = tenants.runAs(as_) { snapshots.recordCurrent(day) }
    private fun history(as_: TenantId = tenant) = tenants.runAs(as_) { snapshots.history(TODAY) }

    @Test
    fun `a validated framework gets one point and a second snapshot of the same day replaces it`() {
        approve(0.40, T0)
        record(TODAY)
        approve(0.45, T0.plusSeconds(3600))
        record(TODAY)

        assertThat(history().single().points).singleElement().satisfies({
            assertThat(it.date).isEqualTo(TODAY)
            assertThat(it.coverage).isEqualTo(0.45)
        })
    }

    @Test
    fun `an evaluation nobody validated is never in the history`() {
        approve(0.40, T0, validate = false)

        assertThat(record(TODAY)).isZero()
        assertThat(history()).isEmpty()
    }

    @Test
    fun `an evaluation without a known coverage leaves no point`() {
        val assessment = UUID.randomUUID()
        deliver(
            AssessmentWasEvaluated(tenant, assessment, "nis2-qnrcs", 1, T0),
            RoadmapWasValidated(tenant, assessment, "sub-marta", T0.plusSeconds(60)),
        )

        assertThat(record(TODAY)).isZero()
    }

    @Test
    fun `the trend compares the latest point with the one 30 days ago`() {
        approve(0.40, T0)
        record(TODAY.minusDays(35))
        approve(0.30, T0.plusSeconds(3600))
        record(TODAY.minusDays(10))
        approve(0.46, T0.plusSeconds(7200))
        record(TODAY)

        val framework = history().single()

        assertThat(framework.points.map { it.coverage }).containsExactly(0.40, 0.30, 0.46)
        assertThat(framework.trend?.deltaPoints).isEqualTo(6)
        assertThat(framework.trend?.days).isEqualTo(35)
    }

    @Test
    fun `one tenant never sees another tenant's points`() {
        val other = TenantId(UUID.randomUUID())
        approve(0.40, T0)
        approve(0.90, T0, as_ = other)
        record(TODAY)
        record(TODAY, as_ = other)

        assertThat(history().single().points.single().coverage).isEqualTo(0.40)
        assertThat(history(other).single().points.single().coverage).isEqualTo(0.90)
    }

    @Test
    fun `RoadmapValidated and ComplianceStateChanged each leave a point for the day they happened`() {
        val correlation = UUID.randomUUID()
        val assessment = UUID.randomUUID()
        deliver(AssessmentWasEvaluated(tenant, assessment, "nis2-qnrcs", 1, T0, coverage = 0.5, openGaps = 2))

        tenants.runAs(tenant) {
            tx.executeWithoutResult {
                publisher.publishEvent(RoadmapValidated(tenant, correlation, assessment, UUID.randomUUID(), "sub-marta", T0.plusSeconds(60)))
            }
        }
        eventually { assertThat(pointDates()).containsExactly(LocalDate.parse("2026-10-01")) }

        val now = Instant.now()
        tenants.runAs(tenant) {
            tx.executeWithoutResult {
                publisher.publishEvent(ComplianceStateChanged(tenant, correlation, now, assessment, "nis2-qnrcs", setOf("PR.AC-1"), emptySet()))
            }
        }
        eventually { assertThat(pointDates()).containsExactly(LocalDate.parse("2026-10-01"), ScoreSnapshots.dayOf(now)) }
    }

    private fun pointDates() = tenants.runAs(tenant) {
        snapshots.history(ScoreSnapshots.today(), days = 400).flatMap { it.points }.map { it.date }
    }

    private fun eventually(check: () -> Unit) {
        val deadline = System.nanoTime() + Duration.ofSeconds(10).toNanos()
        while (true) {
            try {
                return check()
            } catch (e: AssertionError) {
                if (System.nanoTime() > deadline) throw e
                Thread.sleep(50)
            }
        }
    }
}
