package pt.alinha.dashboardreports.internal.web

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import pt.alinha.core.access.RequiresPermission
import pt.alinha.dashboardreports.internal.history.FrameworkHistory
import pt.alinha.dashboardreports.internal.history.ScoreSnapshots

/** `ScoreHistory` in the contract. */
data class ScoreHistory(val items: List<FrameworkHistory>)

/**
 * The current organization's score history (dashboard-reports#12, `getScoreHistory`), for the trend on the client's
 * home and on the consultant's view of one client (`X-Alinha-Tenant`). Same permission as the dashboard it extends,
 * and the tenant always comes from the token (RNF03).
 */
@RestController
@RequestMapping("/api/dashboard-reports/score-history")
class ScoreHistoryController(private val snapshots: ScoreSnapshots) {

    @RequiresPermission("dashboard", "read")
    @GetMapping
    fun history(): ScoreHistory = ScoreHistory(snapshots.history(ScoreSnapshots.today()))
}
