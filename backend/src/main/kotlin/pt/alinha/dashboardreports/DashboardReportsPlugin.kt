package pt.alinha.dashboardreports

import org.springframework.stereotype.Component
import pt.alinha.pluginapi.AlinhaPlugin
import pt.alinha.pluginapi.PluginKind
import pt.alinha.pluginapi.PluginManifest

/** Registers the plugin in the core's Module Registry. Keep in sync with plugin.yaml. */
@Component
class DashboardReportsPlugin : AlinhaPlugin {
    override val manifest = PluginManifest(
        id = "dashboard-reports",
        name = "Dashboard & Reports",
        kind = PluginKind.FEATURE,
        version = "0.1.0",
        publishes = setOf(),
        consumes = setOf(
            "AssessmentEvaluated", "RoadmapValidated", "RiskRegistered", "EvidenceCollected", "ConsultantAssigned",
            "ComplianceStateChanged", "EvidenceWithdrawn",
        ),
        permissions = setOf(PORTFOLIO_READ, TRACEABILITY_READ, DASHBOARD_READ),
        // Only consultants have a portfolio: the client's people see their own organization's dashboard.
        // Traceability is the consultant's working view of one client (alinha#26), with unvalidated results.
        // The compliance dashboard (#4) is the Designated Officer's and their consultant's; an analyst sees only the
        // tasks assigned to them (least privilege, docs/rbac.md).
        rolePermissions = mapOf(
            "consultant" to setOf(PORTFOLIO_READ, TRACEABILITY_READ, DASHBOARD_READ),
            "responsible" to setOf(DASHBOARD_READ),
        ),
    )

    private companion object {
        /** The portfolio dashboard (#3): `GET /api/dashboard-reports/portfolio` and the `/portfolio/overview` page. */
        const val PORTFOLIO_READ = "portfolio:read"

        /** Requirement -> controls -> gaps -> actions -> evidence (alinha#26): `/portfolio/:org/traceability`. */
        const val TRACEABILITY_READ = "traceability:read"

        /** The organization's compliance dashboard (#4) and its PDF report (#5): `GET /api/dashboard-reports/summary`. */
        const val DASHBOARD_READ = "dashboard:read"
    }
}
