package pt.alinha.dashboardreports.internal.readmodel

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.transaction.support.TransactionTemplate
import pt.alinha.core.tenant.TenantContext
import pt.alinha.pluginapi.TenantId
import java.time.Instant
import java.util.UUID

private val T0: Instant = Instant.parse("2026-11-20T10:00:00Z")

// No web environment: the listeners' path, runAs then a transaction, with no HTTP request on the thread.
@SpringBootTest(classes = [ReadModelTestApplication::class], webEnvironment = SpringBootTest.WebEnvironment.NONE)
class ReadModelIntegrationTest {
    companion object {
        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) = ReadModelDatabase.register(registry)
    }

    @Autowired private lateinit var projector: ReadModelProjector
    @Autowired private lateinit var replay: ProjectionReplay
    @Autowired private lateinit var query: ComplianceSummaryQuery
    @Autowired private lateinit var tenants: TenantContext
    @Autowired private lateinit var tx: TransactionTemplate

    private val tenant = TenantId(UUID.randomUUID())
    private val assessment = UUID.randomUUID()
    private val evidenceId = UUID.randomUUID()

    private fun evaluated(at: Instant = T0, tenant: TenantId = this.tenant) =
        AssessmentWasEvaluated(tenant, assessment, "nis2-qnrcs", 1, at)
    private fun validated(at: Instant = T0.plusSeconds(3600)) =
        RoadmapWasValidated(tenant, assessment, UUID.randomUUID(), "sub-marta", at)
    private fun risk(id: UUID = UUID.randomUUID(), at: Instant = T0) = RiskWasRegistered(tenant, id, at)
    private fun collected(outcome: String, at: Instant) =
        EvidenceWasCollected(tenant, "code-repository", evidenceId, setOf("PR.SP-4-S", "PR.AC-1-B"), outcome, "TECHNICALLY_VERIFIED", at)
    private fun assigned(consultant: String, at: Instant) = ConsultantWasAssigned(tenant, UUID.randomUUID(), consultant, at)

    /** As a listener does: the event's tenant, then a transaction. */
    private fun deliver(vararg events: ProjectionEvent, as_: TenantId = tenant) =
        tenants.runAs(as_) { tx.executeWithoutResult { events.forEach(projector::apply) } }

    private fun summary(of: TenantId = tenant) = tenants.runAs(of) { query.summary() }

    @Test
    fun `each event updates the summary`() {
        deliver(evaluated(), validated(), risk(), risk(), collected("NOT_SATISFIED", T0), assigned("sub-marta", T0))

        val s = summary()
        assertThat(s.frameworks).singleElement().satisfies({
            assertThat(it.framework).isEqualTo("nis2-qnrcs")
            assertThat(it.assessmentId).isEqualTo(assessment)
            assertThat(it.catalogueVersion).isEqualTo(1)
            assertThat(it.validated).isTrue()
        })
        assertThat(s.risks).isEqualTo(2)
        assertThat(s.evidence.notSatisfied).isEqualTo(1)
        assertThat(s.consultantId).isEqualTo("sub-marta")
    }

    @Test
    fun `the same event delivered twice gives the same projection`() {
        val risk = risk()
        deliver(evaluated(), risk, collected("SATISFIED", T0))
        val once = summary()

        deliver(evaluated(), risk, collected("SATISFIED", T0))

        assertThat(summary()).isEqualTo(once)
    }

    @Test
    fun `a validation that arrives before its evaluation ends in the same state`() {
        val v = validated()
        deliver(v)
        assertThat(summary().frameworks).isEmpty() // nothing to show until the evaluation arrives
        deliver(evaluated())
        val outOfOrder = summary()

        val other = TenantId(UUID.randomUUID())
        tenants.runAs(other) {
            tx.executeWithoutResult {
                projector.apply(evaluated(tenant = other))
                projector.apply(v.copy(tenantId = other))
            }
        }
        assertThat(outOfOrder.frameworks.single().validated).isTrue()
        assertThat(summary(other).frameworks).isEqualTo(outOfOrder.frameworks)
    }

    @Test
    fun `an older collection of the same evidence never replaces a newer one`() {
        deliver(collected("SATISFIED", T0.plusSeconds(60)), collected("NOT_SATISFIED", T0))

        assertThat(summary().evidence.satisfied).isEqualTo(1)
        assertThat(summary().evidence.notSatisfied).isZero()
    }

    @Test
    fun `a reassignment replaces the consultant, an older one does not`() {
        deliver(assigned("sub-joao", T0.plusSeconds(60)), assigned("sub-marta", T0))

        assertThat(summary().consultantId).isEqualTo("sub-joao")
    }

    @Test
    fun `replaying every event from scratch rebuilds exactly the current projection`() {
        val events = listOf(
            evaluated(), validated(), risk(at = T0.plusSeconds(10)), collected("NOT_SATISFIED", T0),
            collected("SATISFIED", T0.plusSeconds(600)), assigned("sub-marta", T0),
        )
        // Delivered out of order and with a duplicate, as a real bus may.
        deliver(*(events.reversed() + events.first()).toTypedArray())
        val live = summary()
        val liveEvidence = tenants.runAs(tenant) { query.byControl() }

        tenants.runAs(tenant) { tx.executeWithoutResult { replay.rebuild(events) } }

        assertThat(summary()).isEqualTo(live)
        assertThat(tenants.runAs(tenant) { query.byControl() }).isEqualTo(liveEvidence)
    }

    @Test
    fun `an event of tenant A never writes a row of tenant B`() {
        val other = TenantId(UUID.randomUUID())

        assertThrows<IllegalStateException> { deliver(risk(), as_ = other) }

        assertThat(summary(other).risks).isZero()
        assertThat(summary().risks).isZero()
    }

    @Test
    fun `replaying one tenant leaves the other tenants alone`() {
        val other = TenantId(UUID.randomUUID())
        tenants.runAs(other) { tx.executeWithoutResult { projector.apply(RiskWasRegistered(other, UUID.randomUUID(), T0)) } }
        deliver(risk())

        tenants.runAs(tenant) { tx.executeWithoutResult { replay.rebuild(emptyList()) } }

        assertThat(summary().risks).isZero()
        assertThat(summary(other).risks).isEqualTo(1)
    }

    @Test
    fun `the traceability view gets the evidence by control, newest first`() {
        deliver(collected("NOT_SATISFIED", T0))

        val byControl = tenants.runAs(tenant) { query.byControl() }

        assertThat(byControl.keys).containsExactlyInAnyOrder("PR.SP-4-S", "PR.AC-1-B")
        assertThat(byControl.getValue("PR.SP-4-S").single().outcome).isEqualTo("NOT_SATISFIED")
        assertThat(byControl.getValue("PR.SP-4-S").single().provider).isEqualTo("code-repository")
    }
}
