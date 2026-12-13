package pt.alinha.dashboardreports.internal.readiness

import org.springframework.stereotype.Component
import pt.alinha.core.aigateway.AssistantCaller
import pt.alinha.core.aigateway.AssistantPermissionSpec
import pt.alinha.core.aigateway.AssistantTool
import pt.alinha.core.aigateway.AssistantToolResult
import pt.alinha.core.aigateway.AssistantToolSpec
import pt.alinha.core.tenant.TenantContext

private val DASHBOARD_READ = AssistantPermissionSpec("dashboard", "read")

/**
 * How ready the organization is for an audit (ADR 0023): per framework its state, coverage and open gaps, what the
 * platform's automatic checks say, and what the team still owes (gaps, overdue actions, next deadline). Same numbers
 * as the "Pronto para auditoria" page, for whoever holds `dashboard:read`. It reads only: it never changes a status.
 */
@Component
class GetAuditReadinessTool(private val query: AuditReadinessQuery, private val tenants: TenantContext) : AssistantTool {
    override val spec = AssistantToolSpec(
        name = "get_audit_readiness",
        label = "Prontidão para auditoria",
        description = "How close the organization is to an audit: for each framework whether it is ready, close or still " +
            "in preparation, its coverage and open gaps; how many automatic checks pass or fail; and what the team still " +
            "has to do (gaps, overdue actions, next deadline). Use it to say where to start.",
        permission = DASHBOARD_READ,
    )

    override fun call(caller: AssistantCaller, args: Map<String, Any?>): AssistantToolResult? {
        if (!caller.can(DASHBOARD_READ.resource, DASHBOARD_READ.action)) return null
        if (runCatching { tenants.current() }.getOrNull() != caller.tenant) return null
        return AssistantToolResult(readinessFacts(query.readiness()))
    }
}
