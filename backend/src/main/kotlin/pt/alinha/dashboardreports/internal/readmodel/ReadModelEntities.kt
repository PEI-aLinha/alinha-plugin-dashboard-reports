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
import pt.alinha.pluginapi.EvidenceStrength
import java.time.Instant
import java.util.UUID

/*
 * Each event only touches its own columns, and only when it is newer than what they hold. So the same event twice
 * changes nothing, and events in any order end in the same row (dashboard-reports#2's test cases).
 *
 * That "newer than" check reads the row as loaded, so every row an event updates has a @Version: if two deliveries
 * load the same row on separate threads, the second commit fails (optimistic lock) instead of overwriting the first,
 * and its retry re-applies the event to the committed row, where the check is then right.
 */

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
    var coverage: Double? = null
        protected set
    @Column(name = "open_gaps")
    var openGaps: Int? = null
        protected set
    @Version
    @Column(nullable = false)
    var version: Long = 0
        protected set

    fun evaluated(e: AssessmentWasEvaluated) {
        if (evaluatedAt?.isAfter(e.occurredAt) == true) return
        framework = e.framework
        catalogueVersion = e.catalogueVersion
        evaluatedAt = e.occurredAt
        coverage = e.coverage
        openGaps = e.openGaps
    }

    fun validated(e: RoadmapWasValidated) {
        if (validatedAt?.isAfter(e.occurredAt) == true) return
        validatedAt = e.occurredAt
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
    var collectedAt: Instant = e.occurredAt
        protected set
    @Version
    @Column(nullable = false)
    var version: Long = 0
        protected set

    /** A newer collection of the same evidence replaces it (e.g. a check that passes again). */
    fun collected(e: EvidenceWasCollected) {
        if (collectedAt.isAfter(e.occurredAt)) return
        outcome = e.outcome
        strength = e.strength
        controlIds = e.controlIds.sorted().toTypedArray()
        collectedAt = e.occurredAt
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
    var assignedAt: Instant = e.occurredAt
        protected set
    @Version
    @Column(nullable = false)
    var version: Long = 0
        protected set

    fun assigned(e: ConsultantWasAssigned) {
        if (assignedAt.isAfter(e.occurredAt)) return
        consultantId = e.consultantId
        assignedAt = e.occurredAt
    }
}
