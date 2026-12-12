package pt.alinha.dashboardreports.internal.portfolio

import org.springframework.stereotype.Component
import pt.alinha.core.tenant.AssignedTenantReads
import pt.alinha.dashboardreports.internal.history.FrameworkHistory
import pt.alinha.dashboardreports.internal.history.ScoreSnapshots
import pt.alinha.dashboardreports.internal.readmodel.ComplianceSummaryQuery
import pt.alinha.dashboardreports.internal.readmodel.ComplianceSummary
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
    /** Automatic checks that failed in each provider's latest run, all providers together. */
    val failedChecks: Long,
    /** The latest of the last evaluation and the last evidence collected: when the client last did anything. */
    val lastActivityAt: Instant? = null,
    /** Change of the score in percentage points over the trend window (the lowest of the frameworks); null: no history. */
    val scoreDeltaPoints: Int? = null,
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
    private val snapshots: ScoreSnapshots,
) {
    fun summary(): PortfolioSummary = PortfolioSummary(
        reads.readEach { summaries.summary() to snapshots.history(ScoreSnapshots.today()) }
            .mapNotNull { (tenant, read) -> client(tenant.value, read.first, read.second) }
            .sortedBy { it.tenantId },
    )

    /**
     * Null for a client with no evaluated assessment and no failed check: the page lists it from the session as
     * "Sem resultados". The figures are those of the latest evaluation (null coverage when there is none). A pending validation is a framework whose latest evaluated
     * assessment the consultant has not validated yet (`RoadmapValidated`, dashboard-reports#31): one per framework,
     * so a newer evaluation of an already validated framework is pending again.
     */
    private fun client(tenantId: UUID, summary: ComplianceSummary, history: List<FrameworkHistory>): PortfolioClient? {
        val frameworks = summary.frameworks
        val failedChecks = summary.evidence.notSatisfied
        val latest = frameworks.maxByOrNull { it.evaluatedAt }
        if (latest == null && failedChecks == 0L) return null
        val unavailable = buildList {
            // Without an evaluation a null coverage already says "not assessed" (the contract).
            if (latest != null && latest.coverage == null) add(COVERAGE)
            if (latest?.openGaps == null) add(OPEN_GAPS)
            add(OVERDUE_ACTIONS) // roadmap action due dates reach the read models through no event yet
        }
        return PortfolioClient(
            tenantId = tenantId,
            coverage = latest?.coverage,
            openGaps = latest?.openGaps ?: 0,
            pendingValidations = frameworks.count { !it.validated },
            overdueActions = 0,
            lastAssessedAt = latest?.evaluatedAt,
            unavailable = unavailable,
            failedChecks = failedChecks,
            lastActivityAt = listOfNotNull(latest?.evaluatedAt, summary.evidence.lastCollectedAt).maxOrNull(),
            scoreDeltaPoints = history.mapNotNull { it.trend?.deltaPoints }.minOrNull(),
        )
    }

    private companion object {
        const val COVERAGE = "coverage"
        const val OPEN_GAPS = "openGaps"
        const val OVERDUE_ACTIONS = "overdueActions"
    }
}
