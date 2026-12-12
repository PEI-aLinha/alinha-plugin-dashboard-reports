package pt.alinha.dashboardreports.internal.report

import org.slf4j.LoggerFactory
import org.springframework.stereotype.Component
import pt.alinha.core.compliance.CatalogueRegistry
import pt.alinha.core.identity.DisplayName
import pt.alinha.core.identity.UserDirectory
import pt.alinha.dashboardreports.internal.isIdentityFailure
import pt.alinha.dashboardreports.internal.history.ScoreSnapshots
import pt.alinha.dashboardreports.internal.history.ScoreTrend
import pt.alinha.dashboardreports.internal.readmodel.ComplianceSummaryQuery
import pt.alinha.organization.api.OrganizationApi
import java.time.Instant
import java.time.LocalDate

/** The report is only for approved results: before the consultant validates them there is nothing to give a board. */
class RoadmapNotValidatedException : RuntimeException("The organization has no validated roadmap yet")

/** One framework's approved results, as the report shows them (dashboard-reports#5, US17). */
data class ReportedFramework(
    val framework: String,
    /** The catalogue's own title for the version the assessment used (RNF18), never the framework's id. */
    val title: String,
    val catalogueVersion: Int,
    val evaluatedAt: Instant,
    val validatedAt: Instant,
    /** The consultant who validated, in plain Portuguese; null when the identity provider did not answer. */
    val validatedBy: String?,
    /** The Compliance Engine's figures: the share of evaluated controls in place (0..1) and those not compliant. */
    val coverage: Double?,
    val openGaps: Int?,
    /** The change of the score over [ScoreTrend.days] days; null while there is too little history to say. */
    val trend: ScoreTrend? = null,
    /** The controls the Compliance Engine evaluated, with the evidence behind each (source and date). */
    val controls: List<ReportedControl> = emptyList(),
    /** A newer evaluation is still under review: its controls are not shown, so the report keeps to approved results. */
    val controlsHeldBack: Boolean = false,
)

/** [ownerName] is "—" when nobody is assigned and "Nome indisponível" when the identity provider did not answer. */
data class ReportedPlanAction(val title: String, val done: Boolean, val ownerName: String?, val dueDate: LocalDate?)

/**
 * What the PDF says, all of it from the validated read model and the immutable catalogue (NFR05, NFR18): the report
 * never computes a compliance figure and never shows an evaluation the consultant has not approved.
 */
data class ComplianceReport(
    val organization: String,
    val generatedAt: Instant,
    val frameworks: List<ReportedFramework>,
    /** Risks in the register; null when unknown. */
    val riskCount: Long? = null,
    val risks: List<ReportedRisk> = emptyList(),
    val actionPlan: List<ReportedPlanAction> = emptyList(),
)

/**
 * The data of the organization's report (dashboard-reports#5): the CURRENT tenant's validated frameworks only (the
 * read models filter by tenant), with the catalogue version and date of each evaluation, who validated it, and the
 * engine's figures. Names are read from the identity provider on every call and never stored (personal data).
 */
@Component
class ComplianceReportQuery(
    private val summary: ComplianceSummaryQuery,
    private val catalogues: CatalogueRegistry,
    private val organizations: OrganizationApi,
    private val directory: UserDirectory,
    private val details: ReportDetails,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    /** @throws RoadmapNotValidatedException when nothing is validated yet. */
    fun report(): ComplianceReport {
        val frameworks = summary.validatedFrameworks()
        if (frameworks.isEmpty()) throw RoadmapNotValidatedException()
        val plan = details.actionPlan()
        val names = validatedByNames((frameworks.mapNotNull { it.validatedBy } + plan.mapNotNull { it.ownerSub }).distinct())
        val today = ScoreSnapshots.today()
        val latest = summary.summary().frameworks.associateBy { it.framework }
        return ComplianceReport(
            organization = organizations.currentProfile()?.name ?: UNKNOWN_ORGANIZATION,
            generatedAt = Instant.now(),
            frameworks = frameworks.map { framework ->
                ReportedFramework(
                    framework = framework.framework,
                    title = catalogues.get(framework.framework, framework.catalogueVersion)?.title ?: framework.framework,
                    catalogueVersion = framework.catalogueVersion,
                    evaluatedAt = framework.evaluatedAt,
                    validatedAt = framework.validatedAt!!,
                    validatedBy = framework.validatedBy?.let { names[it]?.name ?: UNKNOWN_PERSON },
                    coverage = framework.coverage,
                    openGaps = framework.openGaps,
                    trend = details.trend(framework.framework, today),
                    // The traceability view reads the latest evaluation, which may be a newer one not yet validated.
                    controlsHeldBack = latest[framework.framework]?.assessmentId != framework.assessmentId,
                    controls = if (latest[framework.framework]?.assessmentId == framework.assessmentId) {
                        details.controls(framework.framework)
                    } else {
                        emptyList()
                    },
                )
            },
            riskCount = details.riskCount(),
            risks = details.linkedRisks(),
            actionPlan = plan.map {
                ReportedPlanAction(it.title, it.done, it.ownerSub?.let { sub -> names[sub]?.name ?: UNKNOWN_PERSON }, it.dueDate)
            },
        )
    }

    /**
     * The validating consultants' names. When the identity provider fails, the report still goes out saying the name is
     * unavailable: the decision and its date are the audited facts, not who is shown. Only an identity failure is
     * caught; any other exception is a bug and answers 500.
     */
    private fun validatedByNames(subjects: List<String>): Map<String, DisplayName> {
        if (subjects.isEmpty()) return emptyMap()
        return try {
            directory.names(subjects)
        } catch (e: RuntimeException) {
            if (!e.isIdentityFailure()) throw e
            log.warn("Validator names unavailable for the report: {}", e.javaClass.simpleName)
            emptyMap()
        }
    }

    private companion object {
        /** A registered organization always has a name; this is only a guard for a tenant without a profile. */
        const val UNKNOWN_ORGANIZATION = "Organização"
        const val UNKNOWN_PERSON = "Nome indisponível"
    }
}
