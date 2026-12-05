package pt.alinha.dashboardreports.internal.web

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import pt.alinha.core.access.RequiresPermission
import pt.alinha.core.tenant.TenantAgnostic
import pt.alinha.dashboardreports.internal.portfolio.PortfolioQuery
import pt.alinha.dashboardreports.internal.portfolio.PortfolioSummary

/**
 * The consultant's portfolio dashboard (dashboard-reports#23, `/portfolio/overview`). No `X-Alinha-Tenant`: it reads
 * every client in the token's `tenants` claim, never one chosen by the caller (ADR 0006, ADR 0010).
 */
@RestController
@RequestMapping("/api/dashboard-reports/portfolio")
class PortfolioController(private val portfolio: PortfolioQuery) {

    @TenantAgnostic
    @RequiresPermission("portfolio", "read")
    @GetMapping
    fun summary(): PortfolioSummary = portfolio.summary()
}
