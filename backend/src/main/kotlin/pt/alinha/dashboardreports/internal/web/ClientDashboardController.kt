package pt.alinha.dashboardreports.internal.web

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import pt.alinha.core.access.RequiresPermission
import pt.alinha.dashboardreports.internal.dashboard.ClientDashboard
import pt.alinha.dashboardreports.internal.dashboard.ClientDashboardQuery

/**
 * The current organization's compliance dashboard (#4, `getDashboardSummary`): the Designated Officer's home, and the
 * consultant's view of one client (`X-Alinha-Tenant`). The tenant always comes from the token (RNF03).
 */
@RestController
@RequestMapping("/api/dashboard-reports/summary")
class ClientDashboardController(private val dashboard: ClientDashboardQuery) {

    @RequiresPermission("dashboard", "read")
    @GetMapping
    fun summary(): ClientDashboard = dashboard.dashboard()
}
