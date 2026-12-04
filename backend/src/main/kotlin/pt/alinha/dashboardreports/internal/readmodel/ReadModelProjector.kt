package pt.alinha.dashboardreports.internal.readmodel

import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Propagation
import org.springframework.transaction.annotation.Transactional
import pt.alinha.core.tenant.TenantContext
import java.util.UUID

/**
 * Applies one event to the read models of the CURRENT tenant (dashboard-reports#2). Must run inside
 * `TenantContext.runAs(event)` and a transaction: the listeners do both.
 *
 * Idempotent and order-independent: a key that already exists is updated, never inserted twice, and each event only
 * moves its own columns forward in time (see ReadModelEntities.kt). So redelivery, out-of-order delivery and a replay
 * all end in the same rows.
 *
 * Concurrent deliveries for the same row: the one that commits second fails, with an optimistic lock failure (a row
 * both updated, @Version) or a unique-key violation (a row both inserted). [ReadModelListeners] retries it in a new
 * transaction, which sees the committed row. If it still fails, the listener rethrows, so the Modulith event
 * publication stays incomplete (docs/events.md: nothing redelivers it yet; a replay rebuilds the tenant).
 *
 * Not audited, on purpose (RNF04): these rows are derived from events whose writes the publishing plugin already
 * audited, carry no user input and can be rebuilt. Any other write of this plugin goes to the AuditTrail.
 */
@Component
class ReadModelProjector(
    private val tenants: TenantContext,
    private val assessments: AssessmentSummaryRepository,
    private val risks: RiskEntryRepository,
    private val evidence: EvidenceEntryRepository,
    private val consultants: ConsultantAssignmentRepository,
) {
    @Transactional(propagation = Propagation.MANDATORY)
    fun apply(event: ProjectionEvent) {
        // An event of tenant A must never write a row of tenant B, whoever calls this.
        check(event.tenantId == tenants.current()) { "Event of another tenant: run it inside TenantContext.runAs(event)" }
        when (event) {
            is AssessmentWasEvaluated -> assessmentRow(event.assessmentId).evaluated(event)
            is RoadmapWasValidated -> assessmentRow(event.assessmentId).validated(event)
            is RiskWasRegistered -> if (!risks.existsByRiskId(event.riskId)) {
                risks.save(RiskEntryEntity(UUID.randomUUID(), event.riskId))
            }
            is EvidenceWasCollected -> evidence.findOneByProviderAndEvidenceId(event.provider, event.evidenceId)
                ?.collected(event)
                ?: evidence.save(EvidenceEntryEntity(UUID.randomUUID(), event.provider, event.evidenceId, event))
            is ConsultantWasAssigned -> consultants.findFirstBy()?.assigned(event)
                ?: consultants.save(ConsultantAssignmentEntity(UUID.randomUUID(), event))
        }
    }

    private fun assessmentRow(assessmentId: UUID): AssessmentSummaryEntity =
        assessments.findOneByAssessmentId(assessmentId)
            ?: assessments.save(AssessmentSummaryEntity(UUID.randomUUID(), assessmentId))
}
