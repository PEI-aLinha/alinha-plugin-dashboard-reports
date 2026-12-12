package pt.alinha.dashboardreports.internal.web

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import pt.alinha.core.access.RequiresPermission
import pt.alinha.dashboardreports.internal.readiness.AuditReadiness
import pt.alinha.dashboardreports.internal.readiness.AuditReadinessQuery

/**
 * "Pronto para auditoria" (`getAuditReadiness`): how close each framework is, what the platform checks by itself and
 * what the team still has to do. The Designated Officer's view of their organization, and the consultant's view of one
 * client (`X-Alinha-Tenant`). The tenant always comes from the token (RNF03); read-only, so nothing is audited.
 */
@RestController
@RequestMapping("/api/dashboard-reports/audit-readiness")
class AuditReadinessController(private val readiness: AuditReadinessQuery) {

    @RequiresPermission("dashboard", "read")
    @GetMapping
    fun readiness(): AuditReadiness = readiness.readiness()
}
