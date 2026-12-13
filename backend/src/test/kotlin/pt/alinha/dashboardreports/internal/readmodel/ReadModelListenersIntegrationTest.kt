package pt.alinha.dashboardreports.internal.readmodel

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.context.ApplicationEventPublisher
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.transaction.support.TransactionTemplate
import pt.alinha.assessment.events.AssessmentEvaluated
import pt.alinha.assessment.events.RoadmapValidated
import pt.alinha.core.tenant.TenantContext
import pt.alinha.organization.events.ConsultantAssigned
import pt.alinha.pluginapi.DomainEvent
import pt.alinha.pluginapi.EvidenceCollected
import pt.alinha.pluginapi.EvidenceOutcome
import pt.alinha.pluginapi.EvidenceStrength
import pt.alinha.pluginapi.EvidenceWithdrawn
import pt.alinha.pluginapi.TenantId
import pt.alinha.riskassets.events.RiskRegistered
import java.time.Duration
import java.time.Instant
import java.util.UUID

private val AT: Instant = Instant.parse("2026-12-01T10:00:00Z")

/** The real events of the other plugins, published in a transaction as their services do, reach the read models. */
@SpringBootTest(classes = [ReadModelTestApplication::class], webEnvironment = SpringBootTest.WebEnvironment.NONE)
class ReadModelListenersIntegrationTest {
    companion object {
        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) = ReadModelDatabase.register(registry)
    }

    @Autowired private lateinit var publisher: ApplicationEventPublisher
    @Autowired private lateinit var tx: TransactionTemplate
    @Autowired private lateinit var tenants: TenantContext
    @Autowired private lateinit var query: ComplianceSummaryQuery
    @Autowired private lateinit var assessments: AssessmentSummaryRepository

    private val tenant = TenantId(UUID.randomUUID())
    private val correlation = UUID.randomUUID()

    /**
     * As a publishing service does: as the tenant, inside its transaction. The listeners run after the commit, on
     * other threads.
     */
    private fun publish(vararg events: DomainEvent) =
        tenants.runAs(tenant) { tx.executeWithoutResult { events.forEach(publisher::publishEvent) } }

    private fun summary() = tenants.runAs(tenant) { query.summary() }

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

    private fun evidence(outcome: EvidenceOutcome, at: Instant, id: UUID = UUID.randomUUID()) = EvidenceCollected(
        tenant, correlation, at, "code-repository", id, setOf("PR.SP-4-S"), outcome, EvidenceStrength.TECHNICALLY_VERIFIED,
    )

    @Test
    fun `each consumed event updates the summary`() {
        val assessment = UUID.randomUUID()
        publish(
            AssessmentEvaluated(tenant, correlation, assessment, "nis2-qnrcs", 1, AT),
            RiskRegistered(tenant, correlation, UUID.randomUUID(), AT),
            evidence(EvidenceOutcome.NOT_SATISFIED, AT),
            ConsultantAssigned(tenant, correlation, UUID.randomUUID(), "sub-marta", AT),
        )

        eventually {
            val s = summary()
            assertThat(s.frameworks.map { it.assessmentId to it.framework }).containsExactly(assessment to "nis2-qnrcs")
            assertThat(s.risks).isEqualTo(1)
            assertThat(s.evidence.notSatisfied).isEqualTo(1)
            assertThat(s.consultantId).isEqualTo("sub-marta")
        }
    }

    @Test
    fun `a published EvidenceWithdrawn hides the provider's earlier evidence, and later evidence counts again`() {
        publish(evidence(EvidenceOutcome.NOT_SATISFIED, AT))
        eventually { assertThat(summary().evidence.notSatisfied).isEqualTo(1) }

        publish(EvidenceWithdrawn(tenant, correlation, AT.plusSeconds(60), "code-repository"))
        eventually { assertThat(summary().evidence.notSatisfied).isZero() }

        publish(evidence(EvidenceOutcome.SATISFIED, AT.plusSeconds(120)))
        eventually { assertThat(summary().evidence).satisfies({ assertThat(it.satisfied).isEqualTo(1) }) }
    }

    @Test
    fun `a published RoadmapValidated marks the framework validated`() {
        val assessment = UUID.randomUUID()

        publish(
            AssessmentEvaluated(tenant, correlation, assessment, "nis2-qnrcs", 1, AT),
            RoadmapValidated(tenant, correlation, assessment, UUID.randomUUID(), "sub-marta", AT.plusSeconds(60)),
        )

        eventually {
            assertThat(summary().frameworks).singleElement().satisfies({
                assertThat(it.assessmentId).isEqualTo(assessment)
                assertThat(it.validated).isTrue()
                assertThat(it.validatedAt).isEqualTo(AT.plusSeconds(60))
            })
        }
    }

    @Test
    fun `a validation delivered before its evaluation shows once the evaluation arrives`() {
        val assessment = UUID.randomUUID()

        publish(RoadmapValidated(tenant, correlation, assessment, UUID.randomUUID(), "sub-marta", AT.plusSeconds(60)))
        eventually { assertThat(validatedAtOf(assessment)).containsExactly(AT.plusSeconds(60)) }
        assertThat(summary().frameworks).isEmpty()

        publish(AssessmentEvaluated(tenant, correlation, assessment, "nis2-qnrcs", 1, AT))

        eventually { assertThat(summary().frameworks).singleElement().satisfies({ assertThat(it.validated).isTrue() }) }
    }

    private fun validatedAtOf(assessment: UUID) = tenants.runAs(tenant) {
        tx.execute { listOfNotNull(assessments.findOneByAssessmentId(assessment)?.validatedAt) }
    }

    private fun evaluated(assessment: UUID, at: Instant, coverage: Double?, openGaps: Int?, engine: String?) =
        AssessmentEvaluated(tenant, correlation, assessment, "nis2-qnrcs", 1, at, coverage, openGaps, engine)

    @Test
    fun `an evaluation copies the engine's coverage, open gaps and version from the event`() {
        val assessment = UUID.randomUUID()

        publish(evaluated(assessment, AT, coverage = 0.6, openGaps = 3, engine = "controls-2026.12-v2"))

        eventually {
            assertThat(summary().frameworks).singleElement().satisfies({
                assertThat(it.assessmentId).isEqualTo(assessment)
                assertThat(it.coverage).isEqualTo(0.6)
                assertThat(it.openGaps).isEqualTo(3)
            })
            assertThat(figuresOf(assessment)).containsExactly(Triple(0.6, 3, "controls-2026.12-v2"))
        }
    }

    @Test
    fun `an evaluation copies the number of evaluated controls, and an event without it leaves it unknown`() {
        val withCount = UUID.randomUUID()
        val without = UUID.randomUUID()

        publish(
            AssessmentEvaluated(tenant, correlation, withCount, "nis2-qnrcs", 1, AT, 0.5, 2, "controls-test", 4),
            AssessmentEvaluated(tenant, correlation, without, "soc-cmm", 1, AT.plusSeconds(1)),
        )

        eventually {
            assertThat(evaluatedControlsOf(withCount)).containsExactly(4)
            assertThat(evaluatedControlsOf(without)).containsExactly(null)
        }
    }

    private fun evaluatedControlsOf(assessment: UUID) = tenants.runAs(tenant) {
        tx.execute { listOfNotNull(assessments.findOneByAssessmentId(assessment)).map { it.evaluatedControls } }
    }

    @Test
    fun `an event published before it carried the figures leaves them unknown, never 0`() {
        val assessment = UUID.randomUUID()

        publish(AssessmentEvaluated(tenant, correlation, assessment, "nis2-qnrcs", 1, AT))

        eventually { assertThat(figuresOf(assessment)).containsExactly(Triple(null, null, null)) }
    }

    @Test
    fun `a coverage outside 0 to 1 is left out, and the evaluation is still projected`() {
        val assessment = UUID.randomUUID()

        publish(evaluated(assessment, AT, coverage = 60.0, openGaps = 3, engine = "controls-test"))

        eventually { assertThat(figuresOf(assessment)).containsExactly(Triple(null, 3, "controls-test")) }
    }

    @Test
    fun `an evaluation delivered after a later one keeps its own figures, and the summary keeps the later one`() {
        val later = UUID.randomUUID()
        publish(evaluated(later, AT.plusSeconds(60), coverage = 0.8, openGaps = 1, engine = "controls-v2"))
        eventually { assertThat(summary().frameworks.map { it.assessmentId }).containsExactly(later) }
        val older = UUID.randomUUID()

        publish(evaluated(older, AT, coverage = 0.2, openGaps = 9, engine = "controls-v1"))

        eventually { assertThat(figuresOf(older)).containsExactly(Triple(0.2, 9, "controls-v1")) }
        assertThat(summary().frameworks).singleElement().satisfies({
            assertThat(it.assessmentId).isEqualTo(later)
            assertThat(it.coverage).isEqualTo(0.8)
        })
    }

    private fun figuresOf(assessment: UUID) = tenants.runAs(tenant) {
        tx.execute {
            listOfNotNull(assessments.findOneByAssessmentId(assessment)).map { Triple(it.coverage, it.openGaps, it.engineVersion) }
        }
    }

    @Test
    fun `an event published outside a transaction reaches the read models too`() {
        tenants.runAs(tenant) { publisher.publishEvent(RiskRegistered(tenant, correlation, UUID.randomUUID(), AT)) }

        eventually { assertThat(summary().risks).isEqualTo(1) }
    }

    @Test
    fun `an event whose publishing transaction rolls back never reaches the read models`() {
        tenants.runAs(tenant) {
            tx.executeWithoutResult { status ->
                publisher.publishEvent(RiskRegistered(tenant, correlation, UUID.randomUUID(), AT))
                status.setRollbackOnly()
            }
        }
        val committed = UUID.randomUUID()
        publish(RiskRegistered(tenant, correlation, committed, AT))

        // After-commit listeners never fire for a rollback; the pause only gives a wrong delivery time to show up.
        eventually { assertThat(summary().risks).isEqualTo(1) }
        Thread.sleep(200)
        assertThat(summary().risks).isEqualTo(1)
    }

    @Test
    fun `concurrent collections of the same evidence end with the newest`() {
        val evidenceId = UUID.randomUUID()
        val events = (0 until 8).map { i ->
            evidence(if (i == 7) EvidenceOutcome.NOT_SATISFIED else EvidenceOutcome.SATISFIED, AT.plusSeconds(i * 60L), evidenceId)
        }
        // One transaction each, shuffled: the listeners run in parallel and race on the same row.
        events.shuffled().forEach { publish(it) }

        eventually {
            val s = summary().evidence
            assertThat(s.lastCollectedAt).isEqualTo(AT.plusSeconds(7 * 60L))
            assertThat(s.notSatisfied).isEqualTo(1)
            assertThat(s.satisfied).isZero()
        }
    }
}
