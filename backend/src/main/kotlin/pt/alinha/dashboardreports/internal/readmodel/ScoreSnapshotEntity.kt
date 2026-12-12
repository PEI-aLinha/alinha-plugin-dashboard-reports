package pt.alinha.dashboardreports.internal.readmodel

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.Id
import jakarta.persistence.Table
import jakarta.persistence.Version
import pt.alinha.core.tenant.TenantOwnedEntity
import java.time.LocalDate
import java.util.UUID

@Entity
@Table(schema = "dashboardreports", name = "score_snapshot")
class ScoreSnapshotEntity(
    @Id val id: UUID,
    @Column(nullable = false, updatable = false) val framework: String,
    @Column(name = "snapshot_date", nullable = false, updatable = false) val snapshotDate: LocalDate,
    coverage: Double,
    openGaps: Int?,
    assessmentId: UUID,
) : TenantOwnedEntity() {
    @Column(nullable = false)
    var coverage: Double = coverage
        protected set
    @Column(name = "open_gaps")
    var openGaps: Int? = openGaps
        protected set
    @Column(name = "assessment_id", nullable = false)
    var assessmentId: UUID = assessmentId
        protected set
    @Version
    @Column(nullable = false)
    var version: Long = 0
        protected set

    /** A later snapshot of the same day replaces the earlier one. */
    fun replaceWith(coverage: Double, openGaps: Int?, assessmentId: UUID) {
        this.coverage = coverage
        this.openGaps = openGaps
        this.assessmentId = assessmentId
    }
}
