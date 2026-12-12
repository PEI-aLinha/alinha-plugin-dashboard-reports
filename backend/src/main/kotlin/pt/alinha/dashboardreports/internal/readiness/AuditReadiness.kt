package pt.alinha.dashboardreports.internal.readiness

import pt.alinha.assessment.api.RoadmapDeadlines
import pt.alinha.dashboardreports.internal.dashboard.ClientDashboardEvidence
import pt.alinha.dashboardreports.internal.dashboard.ClientDashboardFramework
import java.time.LocalDate
import java.util.UUID

/** How close one framework is to an assessment by an auditor. A reading of the engine's numbers, never a verdict. */
enum class ReadinessStatus { READY, CLOSE, IN_PROGRESS, UNKNOWN }

/** What the organization still has to do before the audit, most urgent first. */
enum class ReadinessStepKind { VALIDATE_ASSESSMENT, FIX_FAILING_CHECKS, CLOSE_OVERDUE_ACTIONS, CLOSE_GAPS }

data class ReadinessFramework(
    val framework: String,
    val assessmentId: UUID,
    val coverage: Double?,
    val openGaps: Int?,
    val evaluatedControls: Int?,
    val status: ReadinessStatus,
)

/** What the platform checks by itself: the providers' latest collection. */
data class ReadinessSystem(val checksPassing: Long, val checksFailing: Long)

/** What the team still has to do: gaps to close and actions that are late. */
data class ReadinessTeam(val openGaps: Int, val overdueActions: Int, val nextDueOn: LocalDate?)

data class ReadinessStep(val kind: ReadinessStepKind, val count: Int)

/** `AuditReadiness` in the contract (`getAuditReadiness`). */
data class AuditReadiness(
    val frameworks: List<ReadinessFramework>,
    val system: ReadinessSystem,
    val team: ReadinessTeam,
    val steps: List<ReadinessStep>,
)

/** Coverage from which a framework with something left to do is called close. */
const val CLOSE_COVERAGE = 0.75

/**
 * The audit-readiness view: how close each framework is, what the platform does by itself and what the team still has
 * to do. Deterministic and read-only: it re-reads the Compliance Engine's numbers and the roadmap, nothing else decides
 * (RNF05), and no model is involved. A framework is READY only when there are no gaps, no failing automatic check and
 * no overdue action; coverage unknown is UNKNOWN, never zero.
 */
object AuditReadinessCalculator {
    fun of(
        frameworks: List<ClientDashboardFramework>,
        evidence: List<ClientDashboardEvidence>,
        deadlines: RoadmapDeadlines?,
    ): AuditReadiness {
        val system = ReadinessSystem(evidence.sumOf { it.satisfied }, evidence.sumOf { it.notSatisfied })
        val overdue = deadlines?.overdueActions ?: 0
        val team = ReadinessTeam(frameworks.sumOf { it.openGaps ?: 0 }, overdue, deadlines?.nextDueOn)
        val rows = frameworks.map {
            ReadinessFramework(it.framework, it.assessmentId, it.coverage, it.openGaps, it.evaluatedControls, statusOf(it, system, overdue))
        }
        return AuditReadiness(rows, system, team, stepsOf(rows, system, team))
    }

    private fun statusOf(f: ClientDashboardFramework, system: ReadinessSystem, overdue: Int): ReadinessStatus {
        val coverage = f.coverage
        val gaps = f.openGaps
        if (coverage == null || gaps == null) return ReadinessStatus.UNKNOWN
        val clean = gaps == 0 && system.checksFailing == 0L && overdue == 0
        return when {
            clean -> ReadinessStatus.READY
            coverage >= CLOSE_COVERAGE || gaps == 0 -> ReadinessStatus.CLOSE
            else -> ReadinessStatus.IN_PROGRESS
        }
    }

    private fun stepsOf(rows: List<ReadinessFramework>, system: ReadinessSystem, team: ReadinessTeam): List<ReadinessStep> {
        if (rows.isEmpty()) return listOf(ReadinessStep(ReadinessStepKind.VALIDATE_ASSESSMENT, 1))
        return listOfNotNull(
            ReadinessStep(ReadinessStepKind.FIX_FAILING_CHECKS, system.checksFailing.toInt()).takeIf { system.checksFailing > 0 },
            ReadinessStep(ReadinessStepKind.CLOSE_OVERDUE_ACTIONS, team.overdueActions).takeIf { team.overdueActions > 0 },
            ReadinessStep(ReadinessStepKind.CLOSE_GAPS, team.openGaps).takeIf { team.openGaps > 0 },
        )
    }
}
