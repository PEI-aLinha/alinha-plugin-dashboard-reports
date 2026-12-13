package pt.alinha.dashboardreports.internal.readmodel

import jakarta.persistence.LockModeType
import org.springframework.data.jpa.repository.Lock
import org.springframework.data.jpa.repository.Query
import org.springframework.data.repository.Repository
import java.time.LocalDate
import java.util.UUID

/** Plain Repository: every query carries the tenant restriction of [pt.alinha.core.tenant.TenantOwnedEntity]. */
interface ScoreSnapshotRepository : Repository<ScoreSnapshotEntity, UUID> {
    fun save(entity: ScoreSnapshotEntity): ScoreSnapshotEntity

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select s from ScoreSnapshotEntity s where s.framework = :framework and s.snapshotDate = :date")
    fun findLockedByFrameworkAndDate(framework: String, date: LocalDate): ScoreSnapshotEntity?

    @Query("select s from ScoreSnapshotEntity s where s.snapshotDate >= :since order by s.framework, s.snapshotDate")
    fun since(since: LocalDate): List<ScoreSnapshotEntity>

    /** The newest point of each framework before [since], the baseline of a window that starts there. */
    @Query(
        """select s from ScoreSnapshotEntity s where s.snapshotDate < :since
           and not exists (select 1 from ScoreSnapshotEntity n where n.framework = s.framework
                           and n.snapshotDate < :since and n.snapshotDate > s.snapshotDate)
           order by s.framework""",
    )
    fun baselineBefore(since: LocalDate): List<ScoreSnapshotEntity>
}
