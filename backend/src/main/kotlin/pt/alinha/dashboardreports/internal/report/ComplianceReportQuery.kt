package pt.alinha.dashboardreports.internal.report

import org.slf4j.LoggerFactory
import org.springframework.stereotype.Component
import pt.alinha.core.compliance.CatalogueRegistry
import pt.alinha.core.identity.DisplayName
import pt.alinha.core.identity.UserDirectory
import pt.alinha.dashboardreports.internal.isIdentityFailure
import pt.alinha.dashboardreports.internal.readmodel.ComplianceSummaryQuery
import pt.alinha.organization.api.OrganizationApi
import java.time.Instant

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
)

/**
 * What the PDF says, all of it from the validated read model and the immutable catalogue (NFR05, NFR18): the report
 * never computes a compliance figure and never shows an evaluation the consultant has not approved.
 */
data class ComplianceReport(
    val organization: String,
    val generatedAt: Instant,
    val frameworks: List<ReportedFramework>,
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
) {
    private val log = LoggerFactory.getLogger(javaClass)

    /** @throws RoadmapNotValidatedException when nothing is validated yet. */
    fun report(): ComplianceReport {
        val frameworks = summary.validatedFrameworks()
        if (frameworks.isEmpty()) throw RoadmapNotValidatedException()
        val names = validatedByNames(frameworks.mapNotNull { it.validatedBy }.distinct())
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
                )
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
