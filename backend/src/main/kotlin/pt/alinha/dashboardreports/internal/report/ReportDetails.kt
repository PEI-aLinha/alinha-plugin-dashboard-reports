package pt.alinha.dashboardreports.internal.report

import org.slf4j.LoggerFactory
import org.springframework.beans.factory.ObjectProvider
import org.springframework.stereotype.Component
import pt.alinha.dashboardreports.internal.history.ScoreSnapshots
import pt.alinha.dashboardreports.internal.history.ScoreTrend
import pt.alinha.dashboardreports.internal.readmodel.ComplianceSummaryQuery
import pt.alinha.dashboardreports.internal.traceability.CatalogueVersionMissingException
import pt.alinha.dashboardreports.internal.traceability.FrameworkNotFoundException
import pt.alinha.dashboardreports.internal.traceability.TraceabilityService
import pt.alinha.organization.api.TaskApi
import pt.alinha.organization.api.TaskStatus
import pt.alinha.organization.api.TaskView
import pt.alinha.riskassets.api.LinkedRisk
import pt.alinha.riskassets.api.RiskAssetsApi
import pt.alinha.riskassets.api.RiskLevel
import java.time.Instant
import java.time.LocalDate

/** One piece of evidence behind a control: who collected it, when, and whether it supports the control. */
data class ReportedEvidence(val provider: String, val collectedAt: Instant, val satisfied: Boolean)

/** A control with the Compliance Engine's status (compliant, partial, gap) and the evidence collected for it. */
data class ReportedControl(val id: String, val title: String, val status: String, val evidence: List<ReportedEvidence>)

/** A risk linked to a roadmap action, by level (the register's own matrix). */
data class ReportedRisk(val title: String, val level: RiskLevel)

/** An action of the validated plan that has someone assigned. [owner] is resolved by the caller. */
data class ReportedAction(val title: String, val done: Boolean, val ownerSub: String?, val dueDate: LocalDate?)

/**
 * What the report adds to the framework figures (dashboard-reports#12): the score trend, each evaluated control with
 * its evidence, the risks and the action plan. Every part is read through an existing reader (the traceability view,
 * the score history, other plugins' `api`) and each of the other plugins' parts is optional: the report goes out
 * without a part whose plugin is absent, and never computes a status of its own (RNF05).
 */
@Component
class ReportDetails(
    private val traceability: TraceabilityService,
    private val history: ScoreSnapshots,
    private val summary: ComplianceSummaryQuery,
    private val risks: ObjectProvider<RiskAssetsApi>,
    private val tasks: ObjectProvider<TaskApi>,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    fun trend(framework: String, today: LocalDate): ScoreTrend? =
        history.history(today).firstOrNull { it.framework == framework }?.trend

    /** Evaluated controls only, the ones to act on first (gap, partial), then the compliant ones, by id. */
    fun controls(framework: String): List<ReportedControl> {
        val view = try {
            traceability.trace(framework)
        } catch (e: FrameworkNotFoundException) {
            log.warn("No catalogue for {}: the report goes out without its controls", framework)
            return emptyList()
        } catch (e: CatalogueVersionMissingException) {
            log.warn("{}: the report goes out without its controls", e.message)
            return emptyList()
        }
        return view.requirements.flatMap { it.controls }
            .distinctBy { it.id }
            .mapNotNull { control ->
                val status = control.status ?: return@mapNotNull null
                ReportedControl(
                    control.id, control.title, status,
                    control.evidence.take(MAX_EVIDENCE).map { ReportedEvidence(it.provider, it.collectedAt, it.outcome == SATISFIED) },
                )
            }
            .sortedWith(compareBy({ if (it.status == COMPLIANT) 1 else 0 }, { it.id }))
    }

    /** How many risks the register has, and the highest linked to an action of the plan. */
    fun riskCount(): Long = summary.summary().risks

    fun linkedRisks(): List<ReportedRisk> =
        (risks.ifAvailable?.risksByAction() ?: emptyMap()).values.flatten()
            .distinctBy { it.riskId }
            .sortedWith(compareByDescending<LinkedRisk> { it.level }.thenBy { it.title })
            .take(MAX_RISKS)
            .map { ReportedRisk(it.plainLanguage ?: it.title, it.level) }

    /** The plan's assigned actions (organization's tasks of the roadmap), the ones still open first, by due date. */
    fun actionPlan(): List<ReportedAction> =
        (tasks.ifAvailable?.tasks(ROADMAP_ACTION_TASK) ?: emptyList())
            .sortedWith(compareBy<TaskView>({ it.status == TaskStatus.DONE }, { it.dueDate ?: LocalDate.MAX }, { it.title }))
            .take(MAX_ACTIONS)
            .map { ReportedAction(it.title, it.status == TaskStatus.DONE, it.assigneeId, it.dueDate) }

    private companion object {
        const val MAX_EVIDENCE = 2
        const val MAX_RISKS = 10
        const val MAX_ACTIONS = 30
        const val ROADMAP_ACTION_TASK = "assessment-roadmap-action"
        const val SATISFIED = "SATISFIED"
        const val COMPLIANT = "compliant"
    }
}
