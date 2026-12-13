package pt.alinha.dashboardreports.internal.portfolio

import org.slf4j.LoggerFactory
import org.springframework.beans.factory.ObjectProvider
import org.springframework.stereotype.Component
import pt.alinha.assessment.api.AssessmentApi
import pt.alinha.assessment.api.RoadmapDeadlines
import pt.alinha.core.identity.DisplayNameKind
import pt.alinha.core.identity.UserDirectory
import pt.alinha.core.tenant.AssignedTenantReads
import pt.alinha.core.tenant.TenantContext
import pt.alinha.dashboardreports.internal.isIdentityFailure
import pt.alinha.dashboardreports.internal.history.FrameworkHistory
import pt.alinha.dashboardreports.internal.history.ScoreSnapshots
import pt.alinha.dashboardreports.internal.readmodel.ComplianceSummaryQuery
import pt.alinha.dashboardreports.internal.readmodel.ComplianceSummary
import pt.alinha.pluginapi.TenantId
import java.time.Instant
import java.time.LocalDate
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
    /** The earliest date among the client's open roadmap actions that have one (late ones included); null when none. */
    val nextDueOn: LocalDate? = null,
    /** Display name of the person who has that most urgent action; null when it has nobody or the name is unknown. */
    val ownerName: String? = null,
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
    private val tenants: TenantContext,
    private val directory: UserDirectory,
    /** Optional (ADR 0012): without Assessment, or when it fails, the roadmap deadlines are unavailable, not 0. */
    private val assessment: ObjectProvider<AssessmentApi>,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    private class Read(
        val summary: ComplianceSummary,
        val history: List<FrameworkHistory>,
        val deadlines: RoadmapDeadlines?,
    )

    fun summary(): PortfolioSummary {
        val read = reads.readEach { Read(summaries.summary(), snapshots.history(ScoreSnapshots.today()), deadlines()) }
        val owners = ownerNames(read.mapValues { it.value.deadlines?.assigneeId })
        return PortfolioSummary(
            read.mapNotNull { (tenant, r) -> client(tenant.value, r.summary, r.history, r.deadlines, owners[tenant]) }
                .sortedBy { it.tenantId },
        )
    }

    /** Null without the plugin or when it fails: only that figure is lost, never the client's other figures. */
    private fun deadlines(): RoadmapDeadlines? = try {
        assessment.getIfAvailable()?.roadmapDeadlines()
    } catch (e: RuntimeException) {
        log.warn("Roadmap deadlines unavailable for a portfolio client: {}", e.javaClass.simpleName)
        null
    }

    /**
     * The display name of each client's most urgent action's owner, read as that client (the directory only names
     * people related to the current organization). A name only, never an e-mail. Absent when the identity provider does
     * not answer or the account is gone: the page then says "Sem responsável", not a guess.
     */
    private fun ownerNames(assignees: Map<TenantId, String?>): Map<TenantId, String> {
        if (assignees.values.none { it != null }) return emptyMap()
        return reads.readEach { assignees[tenants.current()]?.let(::nameOf) }
            .mapNotNull { (tenant, name) -> name?.let { tenant to it } }.toMap()
    }

    private fun nameOf(subject: String): String? = try {
        directory.names(listOf(subject))[subject]?.takeIf { it.kind == DisplayNameKind.PERSON }?.name
    } catch (e: RuntimeException) {
        if (!e.isIdentityFailure()) throw e
        log.warn("Owner name unavailable for the portfolio: {}", e.javaClass.simpleName)
        null
    }

    /**
     * Null for a client with no evaluated assessment and no failed check: the page lists it from the session as
     * "Sem resultados". The figures are those of the latest evaluation (null coverage when there is none). A pending validation is a framework whose latest evaluated
     * assessment the consultant has not validated yet (`RoadmapValidated`, dashboard-reports#31): one per framework,
     * so a newer evaluation of an already validated framework is pending again.
     */
    private fun client(
        tenantId: UUID,
        summary: ComplianceSummary,
        history: List<FrameworkHistory>,
        deadlines: RoadmapDeadlines?,
        ownerName: String?,
    ): PortfolioClient? {
        val frameworks = summary.frameworks
        val failedChecks = summary.evidence.notSatisfied
        val latest = frameworks.maxByOrNull { it.evaluatedAt }
        if (latest == null && failedChecks == 0L) return null
        val unavailable = buildList {
            // Without an evaluation a null coverage already says "not assessed" (the contract).
            if (latest != null && latest.coverage == null) add(COVERAGE)
            if (latest?.openGaps == null) add(OPEN_GAPS)
            // Read through Assessment's api, never from a read model: without it the count is unknown, not 0.
            if (deadlines == null) add(OVERDUE_ACTIONS)
        }
        return PortfolioClient(
            tenantId = tenantId,
            coverage = latest?.coverage,
            openGaps = latest?.openGaps ?: 0,
            pendingValidations = frameworks.count { !it.validated },
            overdueActions = deadlines?.overdueActions ?: 0,
            lastAssessedAt = latest?.evaluatedAt,
            unavailable = unavailable,
            failedChecks = failedChecks,
            lastActivityAt = listOfNotNull(latest?.evaluatedAt, summary.evidence.lastCollectedAt).maxOrNull(),
            scoreDeltaPoints = history.mapNotNull { it.trend?.deltaPoints }.minOrNull(),
            nextDueOn = deadlines?.nextDueOn,
            ownerName = ownerName,
        )
    }

    private companion object {
        const val COVERAGE = "coverage"
        const val OPEN_GAPS = "openGaps"
        const val OVERDUE_ACTIONS = "overdueActions"
    }
}
