package pt.alinha.dashboardreports.internal.readmodel

import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Transactional
import pt.alinha.dashboardreports.internal.traceability.EvidenceIndex
import pt.alinha.dashboardreports.internal.traceability.EvidenceRef
import pt.alinha.pluginapi.EvidenceOutcome
import java.time.Instant
import java.util.UUID

/** The latest evaluated assessment of one framework, and whether the consultant validated its roadmap. */
data class FrameworkSummary(
    val framework: String,
    val assessmentId: UUID,
    val catalogueVersion: Int,
    val evaluatedAt: Instant,
    val validated: Boolean,
    val validatedAt: Instant?,
    /** The validating consultant's token `sub` (the PDF report names them, #5); null before validation. */
    val validatedBy: String? = null,
    /** The Compliance Engine's coverage (0..1) and controls not compliant; null when not known. */
    val coverage: Double? = null,
    val openGaps: Int? = null,
)

data class EvidenceSummary(val satisfied: Long, val notSatisfied: Long, val lastCollectedAt: Instant?)

/** The per-organization compliance summary (dashboard-reports#2), for the dashboards (#3, #4) and the PDF (#5). */
data class ComplianceSummary(
    val frameworks: List<FrameworkSummary>,
    val risks: Long,
    val evidence: EvidenceSummary,
    val consultantId: String?,
)

/**
 * Reads the read models of the CURRENT tenant. Never a compliance decision of its own: the frameworks' results are
 * the Compliance Engine's, only grouped here (RNF05).
 */
@Component
class ComplianceSummaryQuery(
    private val assessments: AssessmentSummaryRepository,
    private val risks: RiskEntryRepository,
    private val evidence: EvidenceEntryRepository,
    private val consultants: ConsultantAssignmentRepository,
) : EvidenceIndex {

    @Transactional(readOnly = true)
    fun summary(): ComplianceSummary = ComplianceSummary(
        frameworks = latestPerFramework(),
        risks = risks.countBy(),
        // Counted in the database: the summary never loads the evidence rows.
        evidence = EvidenceSummary(
            satisfied = evidence.countCurrent(EvidenceOutcome.SATISFIED),
            notSatisfied = evidence.countCurrent(EvidenceOutcome.NOT_SATISFIED),
            lastCollectedAt = evidence.lastCollectedAt(),
        ),
        consultantId = consultants.findFirstBy()?.consultantId,
    )

    /** For the traceability view: each provider's latest run of evidence, in the current tenant, by control id. */
    @Transactional(readOnly = true)
    override fun byControl(): Map<String, List<EvidenceRef>> =
        evidence.findCurrent()
            .flatMap { e -> e.controlIds.map { it to EvidenceRef(e.provider, e.evidenceId, e.outcome.name, e.strength.name, e.collectedAt) } }
            .groupBy({ it.first }, { it.second })
            .mapValues { (_, refs) -> refs.sortedByDescending { it.collectedAt } }

    /** The latest evaluated assessment of each framework, without the rest of the summary (the portfolio, #23). */
    @Transactional(readOnly = true)
    fun frameworks(): List<FrameworkSummary> = latestPerFramework()

    /**
     * Only assessments that were evaluated: a validation that arrived first (out of order) has no framework yet, and
     * shows once its evaluation does.
     */
    private fun latestPerFramework(): List<FrameworkSummary> =
        assessments.latestPerFramework().map(::summaryOf)

    /**
     * The frameworks whose current results the consultant validated, with who validated them (the organization's
     * dashboard and the PDF report, #4, #5). A newer evaluation still under review is left out.
     */
    @Transactional(readOnly = true)
    fun validatedFrameworks(): List<FrameworkSummary> = assessments.latestValidatedPerFramework().map(::summaryOf)

    private fun summaryOf(latest: AssessmentSummaryEntity) = FrameworkSummary(
        latest.framework!!, latest.assessmentId, latest.catalogueVersion!!, latest.evaluatedAt!!,
        validated = latest.validatedAt != null, validatedAt = latest.validatedAt, validatedBy = latest.validatedBy,
        coverage = latest.coverage, openGaps = latest.openGaps,
    )
}
