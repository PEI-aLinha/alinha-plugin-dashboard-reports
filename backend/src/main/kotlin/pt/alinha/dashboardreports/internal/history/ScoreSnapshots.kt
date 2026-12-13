package pt.alinha.dashboardreports.internal.history

import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Transactional
import pt.alinha.dashboardreports.internal.readmodel.AssessmentSummaryRepository
import pt.alinha.dashboardreports.internal.readmodel.ScoreSnapshotEntity
import pt.alinha.dashboardreports.internal.readmodel.ScoreSnapshotRepository
import java.time.LocalDate
import java.time.ZoneId
import java.time.Instant
import java.util.UUID

/** One framework's score history, oldest first, and its trend (null when there is too little history). */
data class FrameworkHistory(val framework: String, val points: List<ScorePoint>, val trend: ScoreTrend?)

/**
 * Score snapshots of the CURRENT tenant (dashboard-reports#12). A snapshot copies the coverage of the framework's
 * validated assessment from the read model, which copies the Compliance Engine's figure (RNF05): what the client
 * dashboard shows is what the history keeps, and an unvalidated draft never enters it. One point per day and
 * framework, the last one of the day.
 */
@Component
class ScoreSnapshots(
    private val assessments: AssessmentSummaryRepository,
    private val snapshots: ScoreSnapshotRepository,
) {
    /**
     * Stores today's point of every validated framework whose coverage is known. Must run as the tenant (`runAs`),
     * and joins or opens its own transaction. A concurrent insert of the same day fails on the unique key: the caller
     * retries it (ReadModelListeners.retryOnConflict).
     */
    @Transactional
    fun recordCurrent(on: LocalDate): Int {
        val current = assessments.latestValidatedPerFramework().filter { it.coverage != null }
        current.forEach { a ->
            val framework = a.framework!!
            val coverage = a.coverage!!
            val existing = snapshots.findLockedByFrameworkAndDate(framework, on)
            if (existing != null) {
                existing.replaceWith(coverage, a.openGaps, a.assessmentId)
            } else {
                snapshots.save(ScoreSnapshotEntity(UUID.randomUUID(), framework, on, coverage, a.openGaps, a.assessmentId))
            }
        }
        return current.size
    }

    /**
     * The history of the last [days] days (plus the point before them as baseline, so a trend can be told), per
     * framework. A framework with no snapshot is absent: "no history yet" is the page's honest empty state.
     */
    @Transactional(readOnly = true)
    fun history(today: LocalDate, days: Long = ScoreTrend.WINDOW_DAYS): List<FrameworkHistory> {
        val since = today.minusDays(days)
        val points = (snapshots.baselineBefore(since) + snapshots.since(since))
            .groupBy { it.framework }
            .mapValues { (_, rows) -> rows.map { ScorePoint(it.snapshotDate, it.coverage, it.openGaps) }.sortedBy { it.date } }
        return points.toSortedMap().map { (framework, list) -> FrameworkHistory(framework, list, ScoreTrend.of(list, today)) }
    }

    companion object {
        val ZONE: ZoneId = ZoneId.of("Europe/Lisbon")

        fun dayOf(at: Instant): LocalDate = at.atZone(ZONE).toLocalDate()
        fun today(): LocalDate = LocalDate.now(ZONE)
    }
}
