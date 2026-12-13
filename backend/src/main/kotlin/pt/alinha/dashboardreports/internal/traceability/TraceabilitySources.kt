package pt.alinha.dashboardreports.internal.traceability

import java.time.Instant
import java.time.LocalDate
import java.util.UUID

/*
 * Where the traceability view (alinha#26) reads from. Each source answers for the CURRENT tenant only
 * (TenantContext), never for a tenant passed in. A source with no real implementation says "nothing yet" (the
 * defaults below), and the page shows that the data is still to come:
 *   - control results: [EngineControlResults], over the core's EvaluationResults (alinha#177) that assessment
 *     implements (assessment#27, #44)
 *   - roadmap actions: [AssessmentRoadmapActions], over the assessment plugin's public API (`AssessmentApi`; the
 *     core's RoadmapActions has ids only, no title, status or due date)
 *   - evidence: this plugin's read model of EvidenceCollected (ComplianceSummaryQuery, dashboard-reports#2)
 * A real implementation is a bean of the same interface: TraceabilityService takes it when there is one.
 *
 * No tenant parameter, on purpose: like the core's EvaluationResults and ApplicabilityQuery, a source reads the tenant
 * from TenantContext, so no caller can ask for another tenant's data (RNF03). A source must never cache across
 * tenants. Every real implementation comes with a test that two clients of the same consultant each see only their
 * own data, as TraceabilityIntegrationTest does with the fake.
 */

/** The result of the latest evaluation, per control. */
data class EvaluatedControls(
    val catalogueVersion: Int,
    val engineVersion: String,
    /** Control id -> its result. A control the evaluation did not cover (above the target level) is absent. */
    val controls: Map<String, ControlOutcome>,
)

/** `status`: compliant, partial or gap. `reason` (why it is a gap) is null when compliant or unknown. */
data class ControlOutcome(val status: String, val reason: String?)

data class ActionRef(val id: UUID, val title: String, val status: String, val dueDate: LocalDate?)

data class EvidenceRef(
    val provider: String,
    val evidenceId: UUID,
    /** SATISFIED supports the control; NOT_SATISFIED shows a gap (a failed check is evidence too). */
    val outcome: String,
    val strength: String,
    val collectedAt: Instant,
)

fun interface ControlResults {
    /** The latest evaluation of [framework], or null when there is none yet. */
    fun latest(framework: String): EvaluatedControls?
}

fun interface RoadmapActions {
    /** The roadmap actions of [framework], by control id. Empty when there is no roadmap yet. */
    fun byControl(framework: String): Map<String, List<ActionRef>>
}

fun interface EvidenceIndex {
    /** The collected evidence, by control id. Empty when nothing was collected. */
    fun byControl(): Map<String, List<EvidenceRef>>
}

/** "Nothing yet", for every source with no real implementation in the application. */
internal val NO_RESULTS = ControlResults { null }
internal val NO_ACTIONS = RoadmapActions { emptyMap() }
internal val NO_EVIDENCE = EvidenceIndex { emptyMap() }
