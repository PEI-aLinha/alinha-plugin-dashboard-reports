package pt.alinha.dashboardreports.internal.readmodel

import org.springframework.dao.DataIntegrityViolationException
import org.springframework.dao.OptimisticLockingFailureException
import org.springframework.scheduling.annotation.Async
import org.springframework.stereotype.Component
import org.springframework.transaction.event.TransactionalEventListener
import org.springframework.transaction.support.TransactionTemplate
import pt.alinha.assessment.events.AssessmentEvaluated
import pt.alinha.core.tenant.TenantContext
import pt.alinha.organization.events.ConsultantAssigned
import pt.alinha.pluginapi.DomainEvent
import pt.alinha.pluginapi.EvidenceCollected
import pt.alinha.riskassets.events.RiskRegistered

/**
 * Turns the other plugins' domain events into [ProjectionEvent]s and applies them (dashboard-reports#2). Only their
 * `.events` packages are used. The recipe of docs/tenancy.md rule 4: `@Async @TransactionalEventListener` (after the
 * publisher's commit, on another thread), then `runAs(event)` and only then the transaction.
 *
 * `RoadmapWasValidated` has no listener yet: assessment#8 publishes `RoadmapValidated`.
 */
@Component
class ReadModelListeners(
    private val tenants: TenantContext,
    private val tx: TransactionTemplate,
    private val projector: ReadModelProjector,
) {
    @Async
    @TransactionalEventListener
    fun on(event: AssessmentEvaluated) = project(event) {
        AssessmentWasEvaluated(event.tenantId, event.assessmentId, event.framework, event.catalogueVersion, event.occurredAt)
    }

    @Async
    @TransactionalEventListener
    fun on(event: RiskRegistered) = project(event) { RiskWasRegistered(event.tenantId, event.riskId, event.occurredAt) }

    @Async
    @TransactionalEventListener
    fun on(event: EvidenceCollected) = project(event) {
        EvidenceWasCollected(
            event.tenantId, event.provider, event.evidenceId, event.controlIds, event.outcome, event.strength,
            event.occurredAt,
        )
    }

    @Async
    @TransactionalEventListener
    fun on(event: ConsultantAssigned) = project(event) {
        ConsultantWasAssigned(event.tenantId, event.consultantId, event.occurredAt)
    }

    /**
     * Applies the projection of [event] in its tenant. A concurrent delivery for the same row makes the commit fail
     * (see [ReadModelProjector]); a new transaction then sees the committed row, so it is retried a few times. Any
     * other failure, or the last one, propagates: the core's async exception handler logs it with the event's tenant
     * and correlation id, and the publication stays incomplete (a replay of the tenant rebuilds the read models).
     */
    private fun project(event: DomainEvent, projection: () -> ProjectionEvent) {
        val projected = projection()
        tenants.runAs(event) { retryOnConflict { tx.executeWithoutResult { projector.apply(projected) } } }
    }

    internal companion object {
        const val MAX_ATTEMPTS = 3

        /** Runs [block] again, up to [MAX_ATTEMPTS] in all, when it fails on a concurrent write to the same row. */
        fun retryOnConflict(block: () -> Unit) {
            var attempt = 1
            while (true) {
                try {
                    return block()
                } catch (e: RuntimeException) {
                    if (attempt >= MAX_ATTEMPTS || !e.isConflict()) throw e
                    attempt++
                }
            }
        }

        private fun RuntimeException.isConflict() =
            this is OptimisticLockingFailureException || this is DataIntegrityViolationException
    }
}
