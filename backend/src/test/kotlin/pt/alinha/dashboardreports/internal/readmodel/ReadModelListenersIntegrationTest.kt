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
import pt.alinha.core.tenant.TenantContext
import pt.alinha.organization.events.ConsultantAssigned
import pt.alinha.pluginapi.DomainEvent
import pt.alinha.pluginapi.EvidenceCollected
import pt.alinha.pluginapi.EvidenceOutcome
import pt.alinha.pluginapi.EvidenceStrength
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
    @Autowired private lateinit var evaluations: FakeEvaluationResults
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
    fun `an evaluation takes its coverage and open gaps from the Compliance Engine's stored result`() {
        // Arrange: the assessment plugin stored the evaluation before publishing the event, as it does.
        evaluations.store(tenant, evaluation("nis2-qnrcs", catalogueVersion = 1, coverage = 0.6, gaps = 3))
        val assessment = UUID.randomUUID()

        // Act
        publish(AssessmentEvaluated(tenant, correlation, assessment, "nis2-qnrcs", 1, AT))

        // Assert
        eventually {
            assertThat(summary().frameworks).singleElement().satisfies({
                assertThat(it.assessmentId).isEqualTo(assessment)
                assertThat(it.coverage).isEqualTo(0.6)
                assertThat(it.openGaps).isEqualTo(3)
            })
        }
    }

    @Test
    fun `a stored evaluation of another catalogue version gives no figures, never the wrong ones`() {
        evaluations.store(tenant, evaluation("nis2-qnrcs", catalogueVersion = 2, coverage = 0.6, gaps = 3))

        publish(AssessmentEvaluated(tenant, correlation, UUID.randomUUID(), "nis2-qnrcs", 1, AT))

        eventually {
            assertThat(summary().frameworks).singleElement().satisfies({
                assertThat(it.coverage).isNull()
                assertThat(it.openGaps).isNull()
            })
        }
    }

    @Test
    fun `a coverage outside 0 to 1 is left out, and the evaluation is still projected`() {
        evaluations.store(tenant, evaluation("nis2-qnrcs", catalogueVersion = 1, coverage = 60.0, gaps = 3))

        publish(AssessmentEvaluated(tenant, correlation, UUID.randomUUID(), "nis2-qnrcs", 1, AT))

        eventually {
            assertThat(summary().frameworks).singleElement().satisfies({
                assertThat(it.coverage).isNull()
                assertThat(it.openGaps).isEqualTo(3)
            })
        }
    }

    @Test
    fun `an evaluation delivered after a later one takes no figures from the later result`() {
        val later = UUID.randomUUID()
        publish(AssessmentEvaluated(tenant, correlation, later, "nis2-qnrcs", 1, AT.plusSeconds(60)))
        eventually { assertThat(summary().frameworks.map { it.assessmentId }).containsExactly(later) }
        evaluations.store(tenant, evaluation("nis2-qnrcs", catalogueVersion = 1, coverage = 0.6, gaps = 3))
        val older = UUID.randomUUID()

        publish(AssessmentEvaluated(tenant, correlation, older, "nis2-qnrcs", 1, AT))

        eventually { assertThat(figuresOf(older)).containsExactly(null to null) }
    }

    @Test
    fun `a later evaluation a microsecond apart still supersedes, compared at the stored precision`() {
        val later = UUID.randomUUID()
        publish(AssessmentEvaluated(tenant, correlation, later, "nis2-qnrcs", 1, AT.plusNanos(1_000)))
        eventually { assertThat(summary().frameworks.map { it.assessmentId }).containsExactly(later) }
        evaluations.store(tenant, evaluation("nis2-qnrcs", catalogueVersion = 1, coverage = 0.6, gaps = 3))
        val older = UUID.randomUUID()

        // Stored as AT (truncated); compared raw, PostgreSQL would round it up to the later one's microsecond.
        publish(AssessmentEvaluated(tenant, correlation, older, "nis2-qnrcs", 1, AT.plusNanos(600)))

        eventually { assertThat(figuresOf(older)).containsExactly(null to null) }
    }

    private fun figuresOf(assessment: UUID) = tenants.runAs(tenant) {
        tx.execute { listOfNotNull(assessments.findOneByAssessmentId(assessment)).map { it.coverage to it.openGaps } }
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
