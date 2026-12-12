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
import pt.alinha.pluginapi.EvidenceOutcome
import pt.alinha.pluginapi.EvidenceOutcome.NOT_SATISFIED
import pt.alinha.pluginapi.EvidenceOutcome.SATISFIED
import pt.alinha.pluginapi.EvidenceStrength
import pt.alinha.pluginapi.TenantId
import java.time.Instant
import java.util.UUID
import java.util.concurrent.Executors

private val T0: Instant = Instant.parse("2026-11-20T10:00:00Z")

// No web environment: the listeners' path, runAs then a transaction, with no HTTP request on the thread.
@SpringBootTest(classes = [ReadModelTestApplication::class], webEnvironment = SpringBootTest.WebEnvironment.NONE)
class ReadModelIntegrationTest {
    companion object {
        /** How long one delivery holds a row, so the other one has to wait for the lock. */
        private const val HOLD_MS = 300L

        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) = ReadModelDatabase.register(registry)
    }

    @Autowired private lateinit var projector: ReadModelProjector
    @Autowired private lateinit var replay: ProjectionReplay
    @Autowired private lateinit var query: ComplianceSummaryQuery
    @Autowired private lateinit var tenants: TenantContext
    @Autowired private lateinit var tx: TransactionTemplate
    @Autowired private lateinit var assessments: AssessmentSummaryRepository

    private val tenant = TenantId(UUID.randomUUID())
    private val assessment = UUID.randomUUID()
    private val evidenceId = UUID.randomUUID()

    private fun evaluated(at: Instant = T0, tenant: TenantId = this.tenant) =
        AssessmentWasEvaluated(tenant, assessment, "nis2-qnrcs", 1, at)
    private fun validated(at: Instant = T0.plusSeconds(3600), by: String = "sub-marta") =
        RoadmapWasValidated(tenant, assessment, by, at)
    private fun risk(id: UUID = UUID.randomUUID(), at: Instant = T0) = RiskWasRegistered(tenant, id, at)
    private fun collected(
        outcome: EvidenceOutcome,
        at: Instant,
        id: UUID = evidenceId,
        strength: EvidenceStrength = EvidenceStrength.TECHNICALLY_VERIFIED,
    ) = EvidenceWasCollected(tenant, "code-repository", id, setOf("PR.SP-4-S", "PR.AC-1-B"), outcome, strength, at)
    private fun assigned(consultant: String, at: Instant) = ConsultantWasAssigned(tenant, consultant, at)

    /** As a listener does: the event's tenant, then a transaction. */
    private fun deliver(vararg events: ProjectionEvent, as_: TenantId = tenant) =
        tenants.runAs(as_) { tx.executeWithoutResult { events.forEach(projector::apply) } }

    private fun summary(of: TenantId = tenant) = tenants.runAs(of) { query.summary() }

    private fun storedValidator() = tenants.runAs(tenant) {
        tx.execute { assessments.findOneByAssessmentId(assessment)?.validatedBy }
    }

    /** Nothing reads `engine_version` yet, so the test reads the row. */
    private fun storedEngineVersion() = tenants.runAs(tenant) {
        tx.execute { assessments.findOneByAssessmentId(assessment)?.engineVersion }
    }

    @Test
    fun `each event updates the summary`() {
        deliver(evaluated(), validated(), risk(), risk(), collected(NOT_SATISFIED, T0), assigned("sub-marta", T0))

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
    fun `an evaluation's coverage and open gaps reach the summary, and an older one never replaces them`() {
        // Arrange
        val newer = AssessmentWasEvaluated(tenant, assessment, "nis2-qnrcs", 1, T0.plusSeconds(60), coverage = 0.75, openGaps = 4)
        val older = AssessmentWasEvaluated(tenant, assessment, "nis2-qnrcs", 1, T0, coverage = 0.1, openGaps = 30)

        // Act
        deliver(newer, older)

        // Assert
        assertThat(summary().frameworks).singleElement().satisfies({
            assertThat(it.coverage).isEqualTo(0.75)
            assertThat(it.openGaps).isEqualTo(4)
        })
    }

    @Test
    fun `an evaluation without figures leaves them unknown`() {
        deliver(evaluated())

        assertThat(summary().frameworks).singleElement().satisfies({
            assertThat(it.coverage).isNull()
            assertThat(it.openGaps).isNull()
        })
    }

    @Test
    fun `the same event delivered twice gives the same projection`() {
        val risk = risk()
        deliver(evaluated(), risk, collected(SATISFIED, T0))
        val once = summary()

        deliver(evaluated(), risk, collected(SATISFIED, T0))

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
    fun `a validation stores who validated, and two of the same instant keep the lowest subject`() {
        deliver(evaluated(), validated(by = "sub-rui"))
        assertThat(storedValidator()).isEqualTo("sub-rui")

        deliver(validated(by = "sub-ana"))

        assertThat(storedValidator()).isEqualTo("sub-ana")
    }

    @Test
    fun `an older collection of the same evidence never replaces a newer one`() {
        deliver(collected(SATISFIED, T0.plusSeconds(60)), collected(NOT_SATISFIED, T0))

        assertThat(summary().evidence.satisfied).isEqualTo(1)
        assertThat(summary().evidence.notSatisfied).isZero()
    }

    @Test
    fun `events of the same instant end in the same state in any order`() {
        val events = listOf(
            collected(SATISFIED, T0), collected(NOT_SATISFIED, T0),
            assigned("sub-ana", T0), assigned("sub-marta", T0),
        )
        val other = TenantId(UUID.randomUUID())

        events.forEach { deliver(it) }
        events.reversed().forEach { event ->
            val copy = when (event) {
                is EvidenceWasCollected -> event.copy(tenantId = other)
                is ConsultantWasAssigned -> event.copy(tenantId = other)
                else -> event
            }
            deliver(copy, as_ = other)
        }

        assertThat(summary().evidence.notSatisfied).isEqualTo(1)
        assertThat(summary().consultantId).isEqualTo("sub-marta")
        assertThat(summary(other)).isEqualTo(summary())
    }

    @Test
    fun `an evaluation delivered again without figures keeps the ones already stored`() {
        val at = T0.plusNanos(123_456_789)
        deliver(evaluated(at).copy(coverage = 0.6, openGaps = 3, engineVersion = "controls-v2"))

        deliver(evaluated(at))

        assertThat(summary().frameworks.single().coverage).isEqualTo(0.6)
        assertThat(summary().frameworks.single().openGaps).isEqualTo(3)
        assertThat(storedEngineVersion()).isEqualTo("controls-v2")
    }

    @Test
    fun `the latest assessment of a framework is one, whatever order two of the same instant arrived in`() {
        val low = UUID.fromString("10000000-0000-0000-0000-000000000000")
        val high = UUID.fromString("f0000000-0000-0000-0000-000000000000")
        val other = TenantId(UUID.randomUUID())
        fun of(id: UUID, at: Instant = T0, tenant: TenantId = this.tenant) =
            AssessmentWasEvaluated(tenant, id, "nis2-qnrcs", 1, at)

        deliver(of(high))
        deliver(of(low))
        deliver(of(UUID.randomUUID(), T0.minusSeconds(60)))
        // Another organization's newer evaluation of the same framework must not hide this one's.
        deliver(of(UUID.randomUUID(), T0.plusSeconds(60), other), as_ = other)

        assertThat(summary().frameworks.map { it.assessmentId }).containsExactly(high)
    }

    @Test
    fun `a reassignment replaces the consultant, an older one does not`() {
        deliver(assigned("sub-joao", T0.plusSeconds(60)), assigned("sub-marta", T0))

        assertThat(summary().consultantId).isEqualTo("sub-joao")
    }

    @Test
    fun `replaying every event from scratch rebuilds exactly the current projection`() {
        val events = listOf(
            evaluated(), validated(), risk(at = T0.plusSeconds(10)), collected(NOT_SATISFIED, T0),
            collected(SATISFIED, T0.plusSeconds(600)), assigned("sub-marta", T0),
        )
        // Delivered out of order and with a duplicate, as a real bus may.
        deliver(*(events.reversed() + events.first()).toTypedArray())
        val live = summary()
        val liveEvidence = tenants.runAs(tenant) { query.byControl() }

        tenants.runAs(tenant) { tx.executeWithoutResult { replay.rebuild(events.sortedBy { it.occurredAt }.asSequence()) } }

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

        tenants.runAs(tenant) { tx.executeWithoutResult { replay.rebuild(emptySequence()) } }

        assertThat(summary().risks).isZero()
        assertThat(summary(other).risks).isEqualTo(1)
    }

    @Test
    fun `the traceability view gets the evidence by control, newest first`() {
        deliver(collected(NOT_SATISFIED, T0))

        val byControl = tenants.runAs(tenant) { query.byControl() }

        assertThat(byControl.keys).containsExactlyInAnyOrder("PR.SP-4-S", "PR.AC-1-B")
        assertThat(byControl.getValue("PR.SP-4-S").single().outcome).isEqualTo("NOT_SATISFIED")
        assertThat(byControl.getValue("PR.SP-4-S").single().provider).isEqualTo("code-repository")
    }

    @Test
    fun `a new run of a provider replaces its previous evidence, whatever order they arrive in`() {
        // Arrange: providers mint a new evidence id for every check on every run; one run, one instant.
        val monday = collected(NOT_SATISFIED, T0, UUID.randomUUID())
        val tuesday = collected(SATISFIED, T0.plusSeconds(86_400), UUID.randomUUID())
        val otherProvider = collected(NOT_SATISFIED, T0, UUID.randomUUID()).copy(provider = "external-surface")

        // Act: Monday's run is delivered late.
        deliver(tuesday, monday, otherProvider)

        // Assert: Monday's failure is history; the other provider's only run is still current.
        assertThat(summary().evidence).isEqualTo(EvidenceSummary(1, 1, tuesday.occurredAt))
        assertThat(tenants.runAs(tenant) { query.byControl() }.getValue("PR.SP-4-S").map { it.evidenceId })
            .containsExactly(tuesday.evidenceId, otherProvider.evidenceId)
    }

    private fun withdrawn(at: Instant, provider: String = "code-repository") = EvidenceWasWithdrawn(tenant, provider, at)

    @Test
    fun `withdrawn evidence stops counting, in the summary and by control, and only that provider's`() {
        val otherProvider = collected(NOT_SATISFIED, T0, UUID.randomUUID()).copy(provider = "external-surface")
        deliver(collected(NOT_SATISFIED, T0), otherProvider, withdrawn(T0.plusSeconds(60)))

        val s = summary()

        assertThat(s.evidence).isEqualTo(EvidenceSummary(0, 1, otherProvider.occurredAt))
        assertThat(tenants.runAs(tenant) { query.byControl() }.values.flatten().map { it.provider }.distinct())
            .containsExactly("external-surface")
    }

    @Test
    fun `evidence collected again after a withdrawal counts again, and an older one stays out`() {
        val before = collected(NOT_SATISFIED, T0, UUID.randomUUID())
        val after = collected(SATISFIED, T0.plusSeconds(120), UUID.randomUUID())

        deliver(before, withdrawn(T0.plusSeconds(60)), after)

        assertThat(summary().evidence).isEqualTo(EvidenceSummary(1, 0, after.occurredAt))
        assertThat(tenants.runAs(tenant) { query.byControl() }.getValue("PR.SP-4-S").map { it.evidenceId })
            .containsExactly(after.evidenceId)
    }

    @Test
    fun `a collection of the withdrawal's own instant is withdrawn too, as assessment does`() {
        deliver(collected(NOT_SATISFIED, T0), withdrawn(T0))

        assertThat(summary().evidence).isEqualTo(EvidenceSummary(0, 0, null))
    }

    @Test
    fun `a withdrawal ends in the same state in any order, twice, and the latest one wins`() {
        val c = collected(NOT_SATISFIED, T0)
        val w = withdrawn(T0.plusSeconds(60))
        deliver(w, c, w, withdrawn(T0.plusSeconds(30)))

        assertThat(summary().evidence.notSatisfied).isZero()
        // A later withdrawal hides what was collected after the first.
        val later = collected(NOT_SATISFIED, T0.plusSeconds(90), UUID.randomUUID())
        deliver(later)
        assertThat(summary().evidence.notSatisfied).isEqualTo(1)
        deliver(withdrawn(T0.plusSeconds(100)))
        assertThat(summary().evidence.notSatisfied).isZero()
    }

    @Test
    fun `another tenant's withdrawal never hides this tenant's evidence`() {
        val other = TenantId(UUID.randomUUID())
        deliver(collected(NOT_SATISFIED, T0))
        deliver(EvidenceWasWithdrawn(other, "code-repository", T0.plusSeconds(60)), as_ = other)

        assertThat(summary().evidence.notSatisfied).isEqualTo(1)
    }

    @Test
    fun `replaying events with a withdrawal rebuilds the same projection`() {
        val events = listOf(collected(NOT_SATISFIED, T0), withdrawn(T0.plusSeconds(60)), collected(SATISFIED, T0.plusSeconds(120), UUID.randomUUID()))
        deliver(*events.toTypedArray())
        val live = summary()

        tenants.runAs(tenant) { tx.executeWithoutResult { replay.rebuild(events.asSequence()) } }

        assertThat(summary()).isEqualTo(live)
        assertThat(live.evidence).isEqualTo(EvidenceSummary(1, 0, T0.plusSeconds(120)))
    }

    @Test
    fun `another tenant's later run never replaces this tenant's evidence`() {
        val other = TenantId(UUID.randomUUID())
        deliver(collected(NOT_SATISFIED, T0))
        deliver(collected(SATISFIED, T0.plusSeconds(60), UUID.randomUUID()).copy(tenantId = other), as_ = other)

        assertThat(summary().evidence.notSatisfied).isEqualTo(1)
        assertThat(tenants.runAs(tenant) { query.byControl() }.getValue("PR.SP-4-S")).hasSize(1)
    }

    @Test
    fun `a concurrent delivery of the same row waits for it and the newest collection still lands`() {
        deliver(collected(SATISFIED, T0))
        val older = collected(SATISFIED, T0.plusSeconds(60))
        val newer = collected(NOT_SATISFIED, T0.plusSeconds(120))
        val pool = Executors.newFixedThreadPool(2)

        try {
            // This delivery holds the row (its own transaction, as on another thread) while the next one arrives.
            val holding = pool.submit {
                tenants.runAs(tenant) {
                    tx.executeWithoutResult {
                        projector.apply(older)
                        Thread.sleep(HOLD_MS)
                    }
                }
            }
            Thread.sleep(HOLD_MS / 3)
            val waiting = pool.submit { tenants.runAs(tenant) { tx.executeWithoutResult { projector.apply(newer) } } }

            // Neither fails: the second waits for the lock and then applies its event to the committed row.
            holding.get()
            waiting.get()
        } finally {
            pool.shutdownNow()
        }

        assertThat(summary().evidence.notSatisfied).isEqualTo(1)
        assertThat(summary().evidence.satisfied).isZero()
    }

    @Test
    fun `every outcome and strength of the plugin-api is stored and read back`() {
        val events = EvidenceOutcome.entries.flatMap { outcome ->
            EvidenceStrength.entries.map { strength -> collected(outcome, T0, UUID.randomUUID(), strength) }
        }
        deliver(*events.toTypedArray())

        val refs = tenants.runAs(tenant) { query.byControl() }.getValue("PR.SP-4-S")
        assertThat(refs.map { it.outcome to it.strength })
            .containsExactlyInAnyOrderElementsOf(events.map { it.outcome.name to it.strength.name })
        assertThat(summary().evidence.satisfied).isEqualTo(EvidenceStrength.entries.size.toLong())
        assertThat(summary().evidence.notSatisfied).isEqualTo(EvidenceStrength.entries.size.toLong())
    }

    @Test
    fun `a replay longer than one batch keeps every event`() {
        val count = ProjectionReplay.BATCH_SIZE * 2 + 1
        val events = sequence {
            yield(collected(NOT_SATISFIED, T0))
            for (i in 1..count) yield(risk(at = T0.plusSeconds(i.toLong())))
            // The same evidence again after two flush-and-clear: updated, not inserted twice.
            yield(collected(SATISFIED, T0.plusSeconds(count + 1L)))
        }

        tenants.runAs(tenant) { tx.executeWithoutResult { replay.rebuild(events) } }

        assertThat(summary().risks).isEqualTo(count.toLong())
        assertThat(summary().evidence.satisfied).isEqualTo(1)
        assertThat(summary().evidence.notSatisfied).isZero()
    }

    @Test
    fun `a replay refuses events that are not oldest first`() {
        val events = sequenceOf(risk(at = T0.plusSeconds(60)), risk(at = T0))

        assertThrows<IllegalArgumentException> {
            tenants.runAs(tenant) { tx.executeWithoutResult { replay.rebuild(events) } }
        }
    }
}
