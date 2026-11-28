package pt.alinha.dashboardreports.internal.readmodel

import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Propagation
import org.springframework.transaction.annotation.Transactional

/**
 * Rebuilds the CURRENT tenant's read models from scratch (dashboard-reports#2): empties them and applies [events]
 * oldest first. Used for demo data and after a projection change. Same rules as [ReadModelProjector]: inside
 * `TenantContext.runAs` and a transaction, and only events of that tenant.
 */
@Component
class ProjectionReplay(
    private val projector: ReadModelProjector,
    private val assessments: AssessmentSummaryRepository,
    private val risks: RiskEntryRepository,
    private val evidence: EvidenceEntryRepository,
    private val consultants: ConsultantAssignmentRepository,
) {
    @Transactional(propagation = Propagation.MANDATORY)
    fun rebuild(events: List<ProjectionEvent>) {
        assessments.deleteAllOfTenant()
        risks.deleteAllOfTenant()
        evidence.deleteAllOfTenant()
        consultants.deleteAllOfTenant()
        events.sortedBy { it.occurredAt }.forEach(projector::apply)
    }
}
