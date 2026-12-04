package pt.alinha.dashboardreports.internal.readmodel

import org.springframework.beans.factory.ObjectProvider
import org.springframework.dao.DataIntegrityViolationException
import org.springframework.dao.OptimisticLockingFailureException
import org.springframework.scheduling.annotation.Async
import org.springframework.stereotype.Component
import org.springframework.transaction.event.TransactionalEventListener
import org.springframework.transaction.support.TransactionTemplate
import pt.alinha.assessment.events.AssessmentEvaluated
import pt.alinha.core.compliance.EvaluationResults
import pt.alinha.core.tenant.TenantContext
import pt.alinha.organization.events.ConsultantAssigned
import pt.alinha.pluginapi.DomainEvent
import pt.alinha.pluginapi.EvidenceCollected
import pt.alinha.riskassets.events.RiskRegistered
import java.sql.SQLException

/**
 * Turns the other plugins' domain events into [ProjectionEvent]s and applies them (dashboard-reports#2). Only their
 * `.events` packages are used. The recipe of docs/tenancy.md rule 4: `@Async @TransactionalEventListener` (after the
 * publisher's commit, on another thread), then `runAs(event)` and only then the transaction. `fallbackExecution`:
 * an event published outside a transaction is projected too, rather than dropped without a trace.
 *
 * `RoadmapWasValidated` has no listener yet: assessment#8 publishes `RoadmapValidated`.
 */
@Component
class ReadModelListeners(
    private val tenants: TenantContext,
    private val tx: TransactionTemplate,
    private val projector: ReadModelProjector,
    private val assessments: AssessmentSummaryRepository,
    /** The assessment plugin's stored evaluations (core `EvaluationResults`); none in a test without it. */
    private val evaluations: ObjectProvider<EvaluationResults>,
) {
    /**
     * The figures come from the evaluation the assessment plugin stored before publishing the event. Only when it is
     * that framework and catalogue version, and no later evaluation of the framework is already projected (an old
     * event delivered late). `EvaluationResults` does not say which assessment it holds, so a later evaluation of the
     * same catalogue version whose event is not projected yet cannot be told apart.
     *
     * shortcut: the figures are read when the event is projected, so besides that race, a [ProjectionReplay] of events
     * rebuilt without them leaves the tenant's coverage and open gaps unknown ("—"). Both end once
     * `AssessmentEvaluated` carries `coverage` and `openGaps` (an additive change in the assessment plugin) and this
     * listener copies them.
     */
    @Async
    @TransactionalEventListener(fallbackExecution = true)
    fun on(event: AssessmentEvaluated) = project(event) {
        val superseded = assessments.existsByFrameworkAndEvaluatedAtAfter(event.framework, event.occurredAt.asStored())
        val evaluation = evaluations.ifAvailable?.takeUnless { superseded }?.latest(event.framework)
            ?.takeIf { it.framework == event.framework && it.catalogueVersion == event.catalogueVersion }
        AssessmentWasEvaluated(
            event.tenantId, event.assessmentId, event.framework, event.catalogueVersion, event.occurredAt,
            // A figure the column refuses must not lose the whole projection: it is left out instead.
            coverage = evaluation?.coverage?.takeIf { it in COVERAGE }, openGaps = evaluation?.gaps?.size,
        )
    }

    @Async
    @TransactionalEventListener(fallbackExecution = true)
    fun on(event: RiskRegistered) = project(event) { RiskWasRegistered(event.tenantId, event.riskId, event.occurredAt) }

    @Async
    @TransactionalEventListener(fallbackExecution = true)
    fun on(event: EvidenceCollected) = project(event) {
        EvidenceWasCollected(
            event.tenantId, event.provider, event.evidenceId, event.controlIds, event.outcome, event.strength,
            event.occurredAt,
        )
    }

    @Async
    @TransactionalEventListener(fallbackExecution = true)
    fun on(event: ConsultantAssigned) = project(event) {
        ConsultantWasAssigned(event.tenantId, event.consultantId, event.occurredAt)
    }

    /**
     * Applies the projection of [event] in its tenant. A concurrent delivery for the same row makes the commit fail
     * (see [ReadModelProjector]); a new transaction then sees the committed row, so it is retried a few times. Any
     * other failure, or the last one, propagates: the core's async exception handler logs it with the event's tenant
     * and correlation id, and the publication stays incomplete (a replay of the tenant rebuilds the read models).
     */
    /** [projection] runs as the event's tenant, inside the transaction, so it may read through other plugins' apis. */
    private fun project(event: DomainEvent, projection: () -> ProjectionEvent) {
        tenants.runAs(event) { retryOnConflict { tx.executeWithoutResult { projector.apply(projection()) } } }
    }

    internal companion object {
        const val MAX_ATTEMPTS = 3

        /** A share of the evaluated controls; anything else, NaN included, is not a figure. */
        private val COVERAGE = 0.0..1.0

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

        /**
         * A concurrent write to the same row: a stale version, or a duplicate key. Any other broken constraint
         * would fail again on every attempt.
         */
        private fun RuntimeException.isConflict() =
            this is OptimisticLockingFailureException ||
                (this is DataIntegrityViolationException &&
                    generateSequence<Throwable>(this) { it.cause }
                        .any { it is SQLException && it.sqlState == UNIQUE_VIOLATION })

        private const val UNIQUE_VIOLATION = "23505"
    }
}
