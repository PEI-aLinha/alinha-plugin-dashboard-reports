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
 * Concurrent deliveries for the same row are serialized by a row lock (`select … for update`): the second waits for
 * the first to commit and then reads the committed version, so the newest event always lands and no delivery is lost
 * to a bounded number of retries. A row that does not exist yet cannot be locked, so a concurrent insert still fails
 * with a unique-key violation, and [ReadModelListeners] retries it in a new transaction, which now finds (and locks)
 * the committed row. Only a failure that a retry cannot fix makes the listener rethrow: the Modulith event publication
 * then stays incomplete (docs/events.md: nothing redelivers it yet; a replay rebuilds the tenant).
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
    private val withdrawals: ProviderWithdrawalRepository,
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
            is EvidenceWasCollected -> evidence.findLockedByProviderAndEvidenceId(event.provider, event.evidenceId)
                ?.collected(event)
                ?: evidence.save(EvidenceEntryEntity(UUID.randomUUID(), event.provider, event.evidenceId, event))
            is EvidenceWasWithdrawn -> withdrawals.findLockedByProvider(event.provider)?.withdrawn(event)
                ?: withdrawals.save(ProviderWithdrawalEntity(UUID.randomUUID(), event.provider, event))
            is ConsultantWasAssigned -> consultants.findLocked()?.assigned(event)
                ?: consultants.save(ConsultantAssignmentEntity(UUID.randomUUID(), event))
        }
    }

    private fun assessmentRow(assessmentId: UUID): AssessmentSummaryEntity =
        assessments.findLockedByAssessmentId(assessmentId)
            ?: assessments.save(AssessmentSummaryEntity(UUID.randomUUID(), assessmentId))
}
