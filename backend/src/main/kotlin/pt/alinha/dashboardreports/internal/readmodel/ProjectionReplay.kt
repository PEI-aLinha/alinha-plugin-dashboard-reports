package pt.alinha.dashboardreports.internal.readmodel

import jakarta.persistence.EntityManager
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Propagation
import org.springframework.transaction.annotation.Transactional
import java.time.Instant

/**
 * Rebuilds the CURRENT tenant's read models from scratch (dashboard-reports#2): empties them and applies [events]
 * oldest first. Used for demo data and after a projection change. Same rules as [ReadModelProjector]: inside
 * `TenantContext.runAs` and a transaction, and only events of that tenant.
 *
 * Memory: [events] is a [Sequence] read once, so the caller can stream it from its source, and the persistence
 * context is flushed and cleared every [BATCH_SIZE] events. Only one batch of rows is held at a time.
 *
 * shortcut: one transaction for the whole tenant, so nobody ever reads a half-rebuilt summary. Readers are not
 * blocked (PostgreSQL MVCC) and keep the old rows until the commit, but live deliveries for this tenant wait on the
 * row locks until then. Fine for a replay of one SME's events (hundreds to a few thousand). For a tenant with far
 * more, rebuild into shadow tables and swap them instead.
 */
@Component
class ProjectionReplay(
    private val projector: ReadModelProjector,
    private val assessments: AssessmentSummaryRepository,
    private val risks: RiskEntryRepository,
    private val evidence: EvidenceEntryRepository,
    private val consultants: ConsultantAssignmentRepository,
    private val withdrawals: ProviderWithdrawalRepository,
    private val entityManager: EntityManager,
) {
    /** [events] must be in `occurredAt` order (a sequence cannot be sorted without reading it all into memory). */
    @Transactional(propagation = Propagation.MANDATORY)
    fun rebuild(events: Sequence<ProjectionEvent>) {
        assessments.deleteAllOfTenant()
        risks.deleteAllOfTenant()
        evidence.deleteAllOfTenant()
        withdrawals.deleteAllOfTenant()
        consultants.deleteAllOfTenant()
        var previous: Instant? = null
        events.forEachIndexed { i, event ->
            require(previous?.isAfter(event.occurredAt) != true) {
                "Replay events must be oldest first: ${event.occurredAt} came after $previous"
            }
            previous = event.occurredAt
            projector.apply(event)
            if ((i + 1) % BATCH_SIZE == 0) {
                entityManager.flush()
                entityManager.clear()
            }
        }
    }

    companion object {
        const val BATCH_SIZE = 500
    }
}
