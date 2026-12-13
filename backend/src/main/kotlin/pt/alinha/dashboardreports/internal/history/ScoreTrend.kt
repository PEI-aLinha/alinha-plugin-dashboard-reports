package pt.alinha.dashboardreports.internal.history

import java.time.LocalDate
import java.time.temporal.ChronoUnit
import kotlin.math.roundToInt

/** One day's compliance coverage (0..1) of a framework, as the Compliance Engine reported it (never computed here). */
data class ScorePoint(val date: LocalDate, val coverage: Double, val openGaps: Int?)

/** The change in percentage points over [days] days. */
data class ScoreTrend(val deltaPoints: Int, val days: Int) {
    companion object {
        const val WINDOW_DAYS = 30L

        /** Under this much history a change says nothing: it would be noise presented as a trend. */
        const val MIN_SPAN_DAYS = 7L

        /**
         * The documented rule: the latest point against the baseline, which is the last point on or before
         * `today - 30 days`, or the oldest point when the history is shorter than that. Null (no trend) when there is
         * only one point or the baseline is less than [MIN_SPAN_DAYS] days before the latest.
         */
        fun of(points: List<ScorePoint>, today: LocalDate): ScoreTrend? {
            val sorted = points.sortedBy { it.date }
            val latest = sorted.lastOrNull() ?: return null
            val windowStart = today.minusDays(WINDOW_DAYS)
            val baseline = sorted.lastOrNull { it.date <= windowStart } ?: sorted.first()
            val days = ChronoUnit.DAYS.between(baseline.date, latest.date)
            if (days < MIN_SPAN_DAYS) return null
            return ScoreTrend(percent(latest) - percent(baseline), days.toInt())
        }

        private fun percent(point: ScorePoint) = (point.coverage * 100).roundToInt()
    }
}
