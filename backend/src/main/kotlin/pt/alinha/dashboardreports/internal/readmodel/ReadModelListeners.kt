package pt.alinha.dashboardreports.internal.readmodel

import org.springframework.dao.DataIntegrityViolationException
import org.springframework.dao.OptimisticLockingFailureException
import org.springframework.scheduling.annotation.Async
import org.springframework.stereotype.Component
import org.springframework.transaction.event.TransactionalEventListener
import org.springframework.transaction.support.TransactionTemplate
import pt.alinha.assessment.events.AssessmentEvaluated
import pt.alinha.assessment.events.ComplianceStateChanged
import pt.alinha.assessment.events.RoadmapValidated
import pt.alinha.core.tenant.TenantContext
import pt.alinha.dashboardreports.internal.history.ScoreSnapshots
import pt.alinha.organization.events.ConsultantAssigned
import pt.alinha.pluginapi.DomainEvent
import pt.alinha.pluginapi.EvidenceCollected
import pt.alinha.pluginapi.EvidenceWithdrawn
import pt.alinha.riskassets.events.RiskRegistered
import java.sql.SQLException

/**
 * Turns the other plugins' domain events into [ProjectionEvent]s and applies them (dashboard-reports#2). Only their
 * `.events` packages are used. The recipe of docs/tenancy.md rule 4: `@Async @TransactionalEventListener` (after the
 * publisher's commit, on another thread), then `runAs(event)` and only then the transaction. `fallbackExecution`:
 * an event published outside a transaction is projected too, rather than dropped without a trace.
 */
@Component
class ReadModelListeners(
    private val tenants: TenantContext,
    private val tx: TransactionTemplate,
    private val projector: ReadModelProjector,
    private val snapshots: ScoreSnapshots,
) {
    /**
     * The Compliance Engine's figures travel with the event (assessment#50), so they always belong to this evaluation,
     * whatever order events arrive in, and a [ProjectionReplay] keeps them. Copied, never computed (NFR05). An event
     * published before assessment#50 has none: the figures stay unknown ("—").
     */
    @Async
    @TransactionalEventListener(fallbackExecution = true)
    fun on(event: AssessmentEvaluated) = project(event) {
        AssessmentWasEvaluated(
            event.tenantId, event.assessmentId, event.framework, event.catalogueVersion, event.occurredAt,
            // A figure the column refuses must not lose the whole projection: it is left out instead.
            coverage = event.coverage?.takeIf { it in COVERAGE },
            openGaps = event.openGaps?.takeIf { it >= 0 },
            engineVersion = event.engineVersion?.takeIf { it.isNotBlank() },
            evaluatedControls = event.evaluatedControls?.takeIf { it >= 1 },
        )
    }

    /**
     * The consultant validated the assessment's results and roadmap (assessment#8): its framework stops counting as a
     * pending validation in the portfolio (dashboard-reports#31), and the client's dashboard shows it. A validation is
     * final in assessment (no event reopens a roadmap), so nothing ever clears it here. [RoadmapValidated.validatedBy]
     * is kept for the PDF report (#5), which names who validated.
     */
    @Async
    @TransactionalEventListener(fallbackExecution = true)
    fun on(event: RoadmapValidated) = project(event, snapshot = true) {
        RoadmapWasValidated(event.tenantId, event.assessmentId, event.validatedBy, event.occurredAt)
    }

    /**
     * The live state of a validated assessment changed (assessment#70): a point of the score history, in the same
     * delivery. The stored results do not change with it, so the point is the same figure on a new day, or the same
     * day's point again (one per day and framework). Nothing is projected.
     */
    @Async
    @TransactionalEventListener(fallbackExecution = true)
    fun on(event: ComplianceStateChanged) {
        tenants.runAs(event) {
            retryOnConflict { snapshots.recordCurrent(ScoreSnapshots.dayOf(event.occurredAt)) }
        }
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

    /**
     * A provider no longer stands behind what it collected before [EvidenceWithdrawn.occurredAt]: the dashboards stop
     * counting it, until the provider collects again. Read-time filter, so any delivery order ends the same.
     */
    @Async
    @TransactionalEventListener(fallbackExecution = true)
    fun on(event: EvidenceWithdrawn) = project(event) {
        EvidenceWasWithdrawn(event.tenantId, event.provider, event.occurredAt)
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
     * [projection] only maps the event: it runs as the event's tenant, inside the transaction, and reads nothing.
     */
    private fun project(event: DomainEvent, snapshot: Boolean = false, projection: () -> ProjectionEvent) {
        tenants.runAs(event) {
            retryOnConflict {
                tx.executeWithoutResult {
                    projector.apply(projection())
                    // After the projection, in the same transaction: the point sees the validation it is taken for.
                    if (snapshot) snapshots.recordCurrent(ScoreSnapshots.dayOf(event.occurredAt))
                }
            }
        }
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
