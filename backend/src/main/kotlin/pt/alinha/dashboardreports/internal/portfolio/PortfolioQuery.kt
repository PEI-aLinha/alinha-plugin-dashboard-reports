package pt.alinha.dashboardreports.internal.portfolio

import org.springframework.stereotype.Component
import pt.alinha.core.tenant.AssignedTenantReads
import pt.alinha.dashboardreports.internal.readmodel.ComplianceSummaryQuery
import pt.alinha.dashboardreports.internal.readmodel.FrameworkSummary
import java.time.Instant
import java.util.UUID

/** `PortfolioClientSummary` in the contract. [unavailable] names the figures that are placeholders (ADR 0010). */
data class PortfolioClient(
    val tenantId: UUID,
    val coverage: Double?,
    val openGaps: Int,
    val pendingValidations: Int,
    val overdueActions: Int,
    val lastAssessedAt: Instant?,
    val unavailable: List<String>,
)

/** `PortfolioSummary` in the contract. */
data class PortfolioSummary(val items: List<PortfolioClient>)

/**
 * The consultant's portfolio figures (dashboard-reports#23, FR26, US08), from the read models of each client in the
 * token's `tenants` claim, read as that client ([AssignedTenantReads], ADR 0010). Counts and the Compliance Engine's
 * coverage only: no client is labelled compliant or not here (NFR05).
 */
@Component
class PortfolioQuery(
    private val reads: AssignedTenantReads,
    private val summaries: ComplianceSummaryQuery,
) {
    fun summary(): PortfolioSummary = PortfolioSummary(
        reads.readEach { summaries.frameworks() }
            .mapNotNull { (tenant, frameworks) -> client(tenant.value, frameworks) }
            .sortedBy { it.tenantId },
    )

    /**
     * Null for a client with no evaluated assessment: the page lists it from the session as "Sem avaliação". The
     * figures are those of the latest evaluation. A pending validation is a framework whose latest evaluated
     * assessment the consultant has not validated yet (`RoadmapValidated`, dashboard-reports#31): one per framework,
     * so a newer evaluation of an already validated framework is pending again.
     */
    private fun client(tenantId: UUID, frameworks: List<FrameworkSummary>): PortfolioClient? {
        val latest = frameworks.maxByOrNull { it.evaluatedAt } ?: return null
        val unavailable = buildList {
            if (latest.coverage == null) add(COVERAGE)
            if (latest.openGaps == null) add(OPEN_GAPS)
            add(OVERDUE_ACTIONS) // roadmap action due dates reach the read models through no event yet
        }
        return PortfolioClient(
            tenantId = tenantId,
            coverage = latest.coverage,
            openGaps = latest.openGaps ?: 0,
            pendingValidations = frameworks.count { !it.validated },
            overdueActions = 0,
            lastAssessedAt = latest.evaluatedAt,
            unavailable = unavailable,
        )
    }

    private companion object {
        const val COVERAGE = "coverage"
        const val OPEN_GAPS = "openGaps"
        const val OVERDUE_ACTIONS = "overdueActions"
    }
}
