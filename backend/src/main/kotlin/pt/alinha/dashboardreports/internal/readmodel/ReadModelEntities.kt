package pt.alinha.dashboardreports.internal.readmodel

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.EnumType
import jakarta.persistence.Enumerated
import jakarta.persistence.Id
import jakarta.persistence.Table
import jakarta.persistence.Version
import org.hibernate.annotations.JdbcTypeCode
import org.hibernate.type.SqlTypes
import pt.alinha.core.tenant.TenantOwnedEntity
import pt.alinha.pluginapi.EvidenceOutcome
import pt.alinha.pluginapi.EvidenceOutcome.NOT_SATISFIED
import pt.alinha.pluginapi.EvidenceStrength
import java.time.Instant
import java.time.temporal.ChronoUnit
import java.util.UUID

/*
 * Each event only touches its own columns, and only when it is newer than what they hold; two events of the same
 * instant are settled by their content (below), never by which came last. So the same event twice changes nothing,
 * and events in any order end in the same row (dashboard-reports#2's test cases).
 *
 * That "newer than" check reads the row as loaded, so every row an event updates has a @Version, and the projector
 * reads it with a row lock (ReadModelProjector): a concurrent delivery waits for the committed row and re-applies the
 * event there, where the check is then right. The @Version still catches a lost lock (e.g. a future caller that forgets
 * it), failing the commit instead of overwriting.
 */

/** An event's instant at the precision PostgreSQL keeps, so that a redelivery compares equal to the stored value. */
internal fun Instant.asStored(): Instant = truncatedTo(ChronoUnit.MICROS)

/** What one collection says about a piece of evidence. */
private data class Collection(val outcome: EvidenceOutcome, val strength: EvidenceStrength, val controls: String)

/** Between two collections of the same instant, the greater one is kept: a failed check, then the weaker proof. */
private val MOST_CAUTIOUS =
    compareBy<Collection>({ it.outcome == NOT_SATISFIED }, { -it.strength.ordinal }, { it.controls })

@Entity
@Table(schema = "dashboardreports", name = "assessment_summary")
class AssessmentSummaryEntity(
    @Id val id: UUID,
    @Column(name = "assessment_id", nullable = false, updatable = false) val assessmentId: UUID,
) : TenantOwnedEntity() {
    var framework: String? = null
        protected set
    @Column(name = "catalogue_version")
    var catalogueVersion: Int? = null
        protected set
    @Column(name = "evaluated_at")
    var evaluatedAt: Instant? = null
        protected set
    @Column(name = "validated_at")
    var validatedAt: Instant? = null
        protected set
    @Column(name = "validated_by")
    var validatedBy: String? = null
        protected set
    var coverage: Double? = null
        protected set
    @Column(name = "open_gaps")
    var openGaps: Int? = null
        protected set
    @Column(name = "engine_version")
    var engineVersion: String? = null
        protected set
    @Column(name = "evaluated_controls")
    var evaluatedControls: Int? = null
        protected set
    @Version
    @Column(nullable = false)
    var version: Long = 0
        protected set

    /** The same instant is the same evaluation delivered again: figures already known are never replaced. */
    fun evaluated(e: AssessmentWasEvaluated) {
        val at = e.occurredAt.asStored()
        if (evaluatedAt?.isAfter(at) == true) return
        val again = evaluatedAt == at
        framework = e.framework
        catalogueVersion = e.catalogueVersion
        evaluatedAt = at
        coverage = if (again) coverage ?: e.coverage else e.coverage
        openGaps = if (again) openGaps ?: e.openGaps else e.openGaps
        engineVersion = if (again) engineVersion ?: e.engineVersion else e.engineVersion
        evaluatedControls = if (again) evaluatedControls ?: e.evaluatedControls else e.evaluatedControls
    }

    fun validated(e: RoadmapWasValidated) {
        val at = e.occurredAt.asStored()
        if (validatedAt?.isAfter(at) == true) return
        // Two validations of the same instant: the lowest `sub` is kept, an arbitrary but repeatable choice.
        validatedBy = if (validatedAt == at) listOfNotNull(validatedBy, e.validatedBy).min() else e.validatedBy
        validatedAt = at
    }
}

@Entity
@Table(schema = "dashboardreports", name = "risk_entry")
class RiskEntryEntity(
    @Id val id: UUID,
    @Column(name = "risk_id", nullable = false, updatable = false) val riskId: UUID,
) : TenantOwnedEntity()

@Entity
@Table(schema = "dashboardreports", name = "evidence_entry")
class EvidenceEntryEntity(
    @Id val id: UUID,
    @Column(nullable = false, updatable = false) val provider: String,
    @Column(name = "evidence_id", nullable = false, updatable = false) val evidenceId: UUID,
    e: EvidenceWasCollected,
) : TenantOwnedEntity() {
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    var outcome: EvidenceOutcome = e.outcome
        protected set
    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    var strength: EvidenceStrength = e.strength
        protected set
    @JdbcTypeCode(SqlTypes.ARRAY)
    @Column(name = "control_ids", nullable = false)
    var controlIds: Array<String> = e.controlIds.sorted().toTypedArray()
        protected set
    @Column(name = "collected_at", nullable = false)
    var collectedAt: Instant = e.occurredAt.asStored()
        protected set
    @Version
    @Column(nullable = false)
    var version: Long = 0
        protected set

    /** A newer collection of the same evidence replaces it (e.g. a check that passes again). */
    fun collected(e: EvidenceWasCollected) {
        val at = e.occurredAt.asStored()
        if (collectedAt.isAfter(at)) return
        val controls = e.controlIds.sorted()
        val stored = Collection(outcome, strength, controlIds.joinToString(","))
        val incoming = Collection(e.outcome, e.strength, controls.joinToString(","))
        if (collectedAt == at && MOST_CAUTIOUS.compare(incoming, stored) <= 0) return
        outcome = e.outcome
        strength = e.strength
        controlIds = controls.toTypedArray()
        collectedAt = at
    }
}

/** The last time a provider withdrew its evidence: nothing it collected up to then counts (`EvidenceWithdrawn`). */
@Entity
@Table(schema = "dashboardreports", name = "evidence_withdrawal")
class ProviderWithdrawalEntity(
    @Id val id: UUID,
    @Column(nullable = false, updatable = false) val provider: String,
    e: EvidenceWasWithdrawn,
) : TenantOwnedEntity() {
    @Column(name = "withdrawn_at", nullable = false)
    var withdrawnAt: Instant = e.occurredAt.asStored()
        protected set
    @Version
    @Column(nullable = false)
    var version: Long = 0
        protected set

    /** The latest withdrawal wins, whatever order they arrive in. */
    fun withdrawn(e: EvidenceWasWithdrawn) {
        val at = e.occurredAt.asStored()
        if (at.isAfter(withdrawnAt)) withdrawnAt = at
    }
}

@Entity
@Table(schema = "dashboardreports", name = "consultant_assignment")
class ConsultantAssignmentEntity(
    @Id val id: UUID,
    e: ConsultantWasAssigned,
) : TenantOwnedEntity() {
    @Column(name = "consultant_id", nullable = false)
    var consultantId: String = e.consultantId
        protected set
    @Column(name = "assigned_at", nullable = false)
    var assignedAt: Instant = e.occurredAt.asStored()
        protected set
    @Version
    @Column(nullable = false)
    var version: Long = 0
        protected set

    /** Two assignments of the same instant: the greater `sub` is kept, an arbitrary but repeatable choice. */
    fun assigned(e: ConsultantWasAssigned) {
        val at = e.occurredAt.asStored()
        if (assignedAt.isAfter(at) || (assignedAt == at && consultantId >= e.consultantId)) return
        consultantId = e.consultantId
        assignedAt = at
    }
}
