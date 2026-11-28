package pt.alinha.dashboardreports.internal.readmodel

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.Id
import jakarta.persistence.Table
import org.hibernate.annotations.JdbcTypeCode
import org.hibernate.type.SqlTypes
import pt.alinha.core.tenant.TenantOwnedEntity
import java.time.Instant
import java.util.UUID

/*
 * Each event only touches its own columns, and only when it is newer than what they hold. So the same event twice
 * changes nothing, and events in any order end in the same row (dashboard-reports#2's test cases).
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
    @Column(name = "roadmap_id")
    var roadmapId: UUID? = null
        protected set
    @Column(name = "validated_by")
    var validatedBy: String? = null
        protected set
    @Column(name = "validated_at")
    var validatedAt: Instant? = null
        protected set

    fun evaluated(e: AssessmentWasEvaluated) {
        if (evaluatedAt?.isAfter(e.occurredAt) == true) return
        framework = e.framework
        catalogueVersion = e.catalogueVersion
        evaluatedAt = e.occurredAt
    }

    fun validated(e: RoadmapWasValidated) {
        if (validatedAt?.isAfter(e.occurredAt) == true) return
        roadmapId = e.roadmapId
        validatedBy = e.validatedBy
        validatedAt = e.occurredAt
    }
}

@Entity
@Table(schema = "dashboardreports", name = "risk_entry")
class RiskEntryEntity(
    @Id val id: UUID,
    @Column(name = "risk_id", nullable = false, updatable = false) val riskId: UUID,
    @Column(name = "registered_at", nullable = false) val registeredAt: Instant,
) : TenantOwnedEntity()

@Entity
@Table(schema = "dashboardreports", name = "evidence_entry")
class EvidenceEntryEntity(
    @Id val id: UUID,
    @Column(nullable = false, updatable = false) val provider: String,
    @Column(name = "evidence_id", nullable = false, updatable = false) val evidenceId: UUID,
    e: EvidenceWasCollected,
) : TenantOwnedEntity() {
    var outcome: String = e.outcome
        protected set
    var strength: String = e.strength
        protected set
    @JdbcTypeCode(SqlTypes.ARRAY)
    @Column(name = "control_ids", nullable = false)
    var controlIds: Array<String> = e.controlIds.sorted().toTypedArray()
        protected set
    @Column(name = "collected_at", nullable = false)
    var collectedAt: Instant = e.occurredAt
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
    @Column(name = "organization_id", nullable = false)
    var organizationId: UUID = e.organizationId
        protected set
    @Column(name = "consultant_id", nullable = false)
    var consultantId: String = e.consultantId
        protected set
    @Column(name = "assigned_at", nullable = false)
    var assignedAt: Instant = e.occurredAt
        protected set

    fun assigned(e: ConsultantWasAssigned) {
        if (assignedAt.isAfter(e.occurredAt)) return
        organizationId = e.organizationId
        consultantId = e.consultantId
        assignedAt = e.occurredAt
    }
}
