package pt.alinha.dashboardreports.internal.history

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import java.time.LocalDate

class ScoreTrendTest {
    private val today = LocalDate.parse("2026-12-11")
    private fun point(daysAgo: Long, coverage: Double) = ScorePoint(today.minusDays(daysAgo), coverage, null)

    @Test
    fun `no points means no trend`() {
        assertThat(ScoreTrend.of(emptyList(), today)).isNull()
    }

    @Test
    fun `a single point is not a trend`() {
        assertThat(ScoreTrend.of(listOf(point(0, 0.5)), today)).isNull()
    }

    @Test
    fun `less than a week of history is not a trend`() {
        assertThat(ScoreTrend.of(listOf(point(5, 0.40), point(0, 0.50)), today)).isNull()
    }

    @Test
    fun `compares with the last point at or before 30 days ago`() {
        val trend = ScoreTrend.of(listOf(point(60, 0.10), point(31, 0.40), point(20, 0.20), point(0, 0.46)), today)

        assertThat(trend).isEqualTo(ScoreTrend(deltaPoints = 6, days = 31))
    }

    @Test
    fun `with a short history compares with the oldest point and says how many days that is`() {
        val trend = ScoreTrend.of(listOf(point(12, 0.50), point(5, 0.30), point(0, 0.44)), today)

        assertThat(trend).isEqualTo(ScoreTrend(deltaPoints = -6, days = 12))
    }

    @Test
    fun `points are ordered by date whatever order they come in`() {
        val trend = ScoreTrend.of(listOf(point(0, 0.46), point(40, 0.40)), today)

        assertThat(trend?.deltaPoints).isEqualTo(6)
    }
}
