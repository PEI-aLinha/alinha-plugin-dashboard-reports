package pt.alinha.dashboardreports.internal.readmodel

import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Transactional
import pt.alinha.dashboardreports.internal.traceability.EvidenceIndex
import pt.alinha.dashboardreports.internal.traceability.EvidenceRef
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
)

data class EvidenceSummary(val satisfied: Int, val notSatisfied: Int, val lastCollectedAt: Instant?)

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
    fun summary(): ComplianceSummary {
        val entries = evidence.findAllBy()
        return ComplianceSummary(
            frameworks = latestPerFramework(),
            risks = risks.countBy(),
            evidence = EvidenceSummary(
                satisfied = entries.count { it.outcome == SATISFIED },
                notSatisfied = entries.count { it.outcome != SATISFIED },
                lastCollectedAt = entries.maxOfOrNull { it.collectedAt },
            ),
            consultantId = consultants.findFirstBy()?.consultantId,
        )
    }

    /** For the traceability view: the collected evidence of the current tenant, by control id. */
    @Transactional(readOnly = true)
    override fun byControl(): Map<String, List<EvidenceRef>> =
        evidence.findAllBy()
            .flatMap { e -> e.controlIds.map { it to EvidenceRef(e.provider, e.evidenceId, e.outcome, e.strength, e.collectedAt) } }
            .groupBy({ it.first }, { it.second })
            .mapValues { (_, refs) -> refs.sortedByDescending { it.collectedAt } }

    /**
     * Only assessments that were evaluated: a validation that arrived first (out of order) has no framework yet, and
     * shows once its evaluation does.
     */
    private fun latestPerFramework(): List<FrameworkSummary> =
        assessments.findAllBy()
            .filter { it.framework != null && it.evaluatedAt != null && it.catalogueVersion != null }
            .groupBy { it.framework!! }
            .map { (framework, rows) ->
                val latest = rows.maxBy { it.evaluatedAt!! }
                FrameworkSummary(
                    framework, latest.assessmentId, latest.catalogueVersion!!, latest.evaluatedAt!!,
                    validated = latest.validatedAt != null, validatedAt = latest.validatedAt,
                )
            }
            .sortedBy { it.framework }

    private companion object {
        const val SATISFIED = "SATISFIED"
    }
}
