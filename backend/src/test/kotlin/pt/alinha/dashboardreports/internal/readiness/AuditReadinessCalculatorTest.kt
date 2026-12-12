package pt.alinha.dashboardreports.internal.readiness

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import pt.alinha.assessment.api.RoadmapDeadlines
import pt.alinha.dashboardreports.internal.dashboard.ClientDashboardEvidence
import pt.alinha.dashboardreports.internal.dashboard.ClientDashboardFramework
import java.time.Instant
import java.time.LocalDate
import java.util.UUID

class AuditReadinessCalculatorTest {
    private val at = Instant.parse("2026-12-10T10:00:00Z")

    private fun framework(
        name: String = "nis2-qnrcs", coverage: Double? = 0.5, openGaps: Int? = 3, evaluated: Int? = 100,
    ) = ClientDashboardFramework(name, 1, UUID.randomUUID(), "engine-1", coverage, openGaps, at, evaluated)

    private fun evidence(provider: String, satisfied: Long, notSatisfied: Long) =
        ClientDashboardEvidence(provider, satisfied, notSatisfied, at)

    private val none = RoadmapDeadlines.NONE

    @Test
    fun `without a validated assessment nothing is known and the first step is to finish one`() {
        val result = AuditReadinessCalculator.of(emptyList(), emptyList(), none)

        assertThat(result.frameworks).isEmpty()
        assertThat(result.steps.map { it.kind }).containsExactly(ReadinessStepKind.VALIDATE_ASSESSMENT)
    }

    @Test
    fun `a framework with no gaps, no failing checks and nothing overdue is ready`() {
        val result = AuditReadinessCalculator.of(
            listOf(framework(coverage = 1.0, openGaps = 0)), listOf(evidence("code-repository", 5, 0)), none,
        )

        assertThat(result.frameworks.single().status).isEqualTo(ReadinessStatus.READY)
        assertThat(result.steps).isEmpty()
    }

    @Test
    fun `high coverage with something left is close, low coverage is in progress`() {
        val close = AuditReadinessCalculator.of(listOf(framework(coverage = 0.8, openGaps = 2)), emptyList(), none)
        val far = AuditReadinessCalculator.of(listOf(framework(coverage = 0.4, openGaps = 20)), emptyList(), none)

        assertThat(close.frameworks.single().status).isEqualTo(ReadinessStatus.CLOSE)
        assertThat(far.frameworks.single().status).isEqualTo(ReadinessStatus.IN_PROGRESS)
    }

    @Test
    fun `a failing automatic check keeps an otherwise complete framework from being ready`() {
        val result = AuditReadinessCalculator.of(
            listOf(framework(coverage = 1.0, openGaps = 0)), listOf(evidence("external-surface", 4, 1)), none,
        )

        assertThat(result.frameworks.single().status).isEqualTo(ReadinessStatus.CLOSE)
        assertThat(result.system.checksFailing).isEqualTo(1)
    }

    @Test
    fun `overdue actions also keep it from being ready`() {
        val result = AuditReadinessCalculator.of(
            listOf(framework(coverage = 1.0, openGaps = 0)), emptyList(), RoadmapDeadlines(2, LocalDate.of(2026, 12, 1), null),
        )

        assertThat(result.frameworks.single().status).isEqualTo(ReadinessStatus.CLOSE)
    }

    @Test
    fun `unknown coverage is unknown, never zero`() {
        val result = AuditReadinessCalculator.of(listOf(framework(coverage = null, openGaps = null)), emptyList(), none)

        assertThat(result.frameworks.single().status).isEqualTo(ReadinessStatus.UNKNOWN)
    }

    @Test
    fun `automatic work is split from the team's work and summed over providers`() {
        val result = AuditReadinessCalculator.of(
            listOf(framework(openGaps = 7)),
            listOf(evidence("code-repository", 6, 2), evidence("external-surface", 3, 1)),
            RoadmapDeadlines(4, LocalDate.of(2026, 12, 20), "ana"),
        )

        assertThat(result.system.checksPassing).isEqualTo(9)
        assertThat(result.system.checksFailing).isEqualTo(3)
        assertThat(result.team.openGaps).isEqualTo(7)
        assertThat(result.team.overdueActions).isEqualTo(4)
        assertThat(result.team.nextDueOn).isEqualTo(LocalDate.of(2026, 12, 20))
    }

    @Test
    fun `steps come in order - failing checks, overdue actions, then the remaining gaps`() {
        val result = AuditReadinessCalculator.of(
            listOf(framework(openGaps = 7)), listOf(evidence("code-repository", 6, 2)), RoadmapDeadlines(4, null, null),
        )

        assertThat(result.steps.map { it.kind to it.count }).containsExactly(
            ReadinessStepKind.FIX_FAILING_CHECKS to 2, ReadinessStepKind.CLOSE_OVERDUE_ACTIONS to 4, ReadinessStepKind.CLOSE_GAPS to 7,
        )
    }

    @Test
    fun `with several frameworks the result lists each one and the steps count the gaps of all`() {
        val result = AuditReadinessCalculator.of(
            listOf(framework("nis2-qnrcs", 0.9, 3), framework("essential-practices", 0.5, 12)), emptyList(), none,
        )

        assertThat(result.frameworks.map { it.framework }).containsExactly("nis2-qnrcs", "essential-practices")
        assertThat(result.team.openGaps).isEqualTo(15)
    }
}
