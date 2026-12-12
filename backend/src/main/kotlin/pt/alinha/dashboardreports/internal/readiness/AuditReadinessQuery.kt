package pt.alinha.dashboardreports.internal.readiness

import org.slf4j.LoggerFactory
import org.springframework.beans.factory.ObjectProvider
import org.springframework.stereotype.Component
import pt.alinha.assessment.api.AssessmentApi
import pt.alinha.assessment.api.RoadmapDeadlines
import pt.alinha.dashboardreports.internal.dashboard.ClientDashboardQuery

/**
 * "Pronto para auditoria" for the current organization (consultant: the client picked with `X-Alinha-Tenant`): the
 * dashboard's frameworks and evidence plus the roadmap's deadlines, read once and combined by
 * [AuditReadinessCalculator]. Without the assessment plugin, or if it fails, the deadlines are left out and the rest
 * still shows: only that figure is lost.
 */
@Component
class AuditReadinessQuery(
    private val dashboard: ClientDashboardQuery,
    private val assessment: ObjectProvider<AssessmentApi>,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    fun readiness(): AuditReadiness {
        val summary = dashboard.dashboard()
        return AuditReadinessCalculator.of(summary.frameworks, summary.evidence, deadlines())
    }

    private fun deadlines(): RoadmapDeadlines? = try {
        assessment.getIfAvailable()?.roadmapDeadlines()
    } catch (e: RuntimeException) {
        log.warn("Roadmap deadlines unavailable for the audit readiness: {}", e.javaClass.simpleName)
        null
    }
}
