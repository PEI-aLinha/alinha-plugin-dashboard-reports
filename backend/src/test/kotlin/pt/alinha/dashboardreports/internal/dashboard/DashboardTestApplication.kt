package pt.alinha.dashboardreports.internal.dashboard

import org.springframework.boot.SpringBootConfiguration
import org.springframework.boot.autoconfigure.EnableAutoConfiguration
import org.springframework.boot.persistence.autoconfigure.EntityScan
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Import
import org.springframework.context.annotation.Primary
import org.springframework.data.jpa.repository.config.EnableJpaRepositories
import org.springframework.http.HttpStatus
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.security.oauth2.jwt.JwtDecoder
import org.springframework.web.ErrorResponseException
import pt.alinha.core.access.internal.AccessWebConfig
import pt.alinha.core.access.internal.RequiresPermissionInterceptor
import pt.alinha.core.access.internal.RolePermissionRegistry
import pt.alinha.core.access.internal.SecurityConfig
import pt.alinha.core.audit.internal.AuditActor
import pt.alinha.core.audit.internal.AuditEventEntity
import pt.alinha.core.audit.internal.JpaAuditTrail
import pt.alinha.core.compliance.AreaScoring
import pt.alinha.core.compliance.CatalogueRegistry
import pt.alinha.core.compliance.Evaluation
import pt.alinha.core.compliance.EvaluationResults
import pt.alinha.core.identity.DisplayName
import pt.alinha.core.identity.DisplayNameKind
import pt.alinha.core.identity.UserDirectory
import pt.alinha.core.registry.PluginRegistry
import pt.alinha.core.tenant.ConsultantContact
import pt.alinha.core.tenant.ConsultantContacts
import pt.alinha.core.tenant.TenantContext
import pt.alinha.core.tenant.internal.CorrelationIdFilter
import pt.alinha.core.tenant.internal.HibernateTenantResolver
import pt.alinha.core.tenant.internal.JwtTenantContext
import pt.alinha.core.tenant.internal.ScopedCorrelationContext
import pt.alinha.core.tenant.internal.TenantResolutionInterceptor
import pt.alinha.core.tenant.internal.TenantWebConfig
import pt.alinha.dashboardreports.DashboardReportsPlugin
import pt.alinha.dashboardreports.internal.readmodel.AssessmentSummaryEntity
import pt.alinha.dashboardreports.internal.readmodel.AssessmentSummaryRepository
import pt.alinha.dashboardreports.internal.readmodel.ComplianceSummaryQuery
import pt.alinha.dashboardreports.internal.readmodel.ReadModelProjector
import pt.alinha.dashboardreports.internal.report.ComplianceReportPdf
import pt.alinha.dashboardreports.internal.report.ComplianceReportQuery
import pt.alinha.dashboardreports.internal.report.ComplianceReportService
import pt.alinha.dashboardreports.internal.web.ClientDashboardController
import pt.alinha.dashboardreports.internal.web.ReportController
import pt.alinha.dashboardreports.internal.web.ReportProblems
import pt.alinha.organization.api.AddressView
import pt.alinha.organization.api.ContactsView
import pt.alinha.organization.api.OrganizationApi
import pt.alinha.organization.api.OrganizationProfileView
import pt.alinha.organization.api.PermanentContactView
import java.time.Instant
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/**
 * The dashboard and report endpoints with the core's real RBAC, tenant resolution, tenant filter and audit trail; the
 * JWT decoder and the identity-provider reads are fakes. Token value: `<role>.<sub>.<tenant>[~<tenant>...]`, as in the
 * portfolio tests.
 */
@SpringBootConfiguration
@EnableAutoConfiguration
@EntityScan(basePackageClasses = [AssessmentSummaryEntity::class, AuditEventEntity::class])
@EnableJpaRepositories(basePackageClasses = [AssessmentSummaryRepository::class])
@Import(
    SecurityConfig::class, AccessWebConfig::class, RequiresPermissionInterceptor::class,
    RolePermissionRegistry::class, PluginRegistry::class,
    TenantWebConfig::class, TenantResolutionInterceptor::class, JwtTenantContext::class,
    HibernateTenantResolver::class, CorrelationIdFilter::class, ScopedCorrelationContext::class,
    DashboardReportsPlugin::class, ReadModelProjector::class, ClientDashboardQuery::class, ClientDashboardController::class,
    AreaScoresSource::class, AreaScoring::class,
    CatalogueRegistry::class, AuditActor::class, JpaAuditTrail::class,
    ComplianceSummaryQuery::class,
    pt.alinha.dashboardreports.internal.history.ScoreSnapshots::class,
    pt.alinha.dashboardreports.internal.web.ScoreHistoryController::class,
    pt.alinha.dashboardreports.internal.report.ReportDetails::class,
    pt.alinha.dashboardreports.internal.traceability.TraceabilityService::class,
    ComplianceReportQuery::class, ComplianceReportPdf::class, ComplianceReportService::class,
    ReportController::class, ReportProblems::class,
)
class DashboardTestApplication {
    @Bean
    @Primary
    fun testJwtDecoder(): JwtDecoder = JwtDecoder { token ->
        val (role, sub, tenants) = (token.split(".") + listOf("", "")).take(3)
        val builder = Jwt.withTokenValue(token).header("alg", "none").subject(sub).claim("email_verified", true)
            .claim("realm_access", mapOf("roles" to listOf(role)))
        when {
            tenants.isEmpty() -> Unit
            role == "consultant" -> builder.claim("tenants", tenants.split("~"))
            else -> builder.claim("tenant_id", tenants)
        }
        builder.build()
    }

    @Bean fun evaluations() = FakeEvaluations()

    @Bean fun identity(tenants: TenantContext) = FakeIdentity(tenants)

    @Bean fun organizations(tenants: TenantContext) = FakeOrganizations(tenants)
}

/** The current tenant's organization, as the organization plugin answers it (the report's title). */
class FakeOrganizations(private val tenants: TenantContext) : OrganizationApi {
    val names = ConcurrentHashMap<UUID, String>()

    override fun currentProfile(): OrganizationProfileView? {
        val name = names[tenants.current().value] ?: return null
        val zero = Instant.parse("2026-01-01T00:00:00Z")
        return OrganizationProfileView(
            id = tenants.current().value, version = 0, name = name, nif = "500000000", cae = "62010",
            sector = "informacao-comunicacao", subsector = null, sectorAnnex = "I", services = "desenvolvimento",
            employees = 10, turnover = 1_000_000,
            address = AddressView("Rua Central 1", "3800-000", "Aveiro"),
            contacts = ContactsView("234000000", "geral@empresa.pt"),
            permanentContact = PermanentContactView("Ana", "234000000"),
            domain = "empresa.pt", registeredAt = zero, updatedAt = zero,
        )
    }
}

/**
 * The core's [ConsultantContacts] and [UserDirectory] over one in-memory identity provider: e-mails per tenant (the
 * consultants holding it), consultants without an e-mail per tenant, emergency phones and names per `sub`.
 * [contactsDown] and [namesDown] make them fail as the real ones do (503 `IDENTITY_UNAVAILABLE`).
 */
class FakeIdentity(private val tenants: TenantContext) : ConsultantContacts, UserDirectory {
    val emails = ConcurrentHashMap<UUID, Map<String, String>>()
    val withoutEmail = ConcurrentHashMap<UUID, Set<String>>()
    val phones = ConcurrentHashMap<String, String>()
    val names = ConcurrentHashMap<String, String>()
    @Volatile var contactsDown = false
    @Volatile var namesDown = false
    /** Not an outage: a bug in the reading code, which the dashboard must not hide as "unavailable". */
    @Volatile var contactsBug = false

    fun reset() {
        emails.clear(); withoutEmail.clear(); phones.clear(); names.clear()
        contactsDown = false; namesDown = false; contactsBug = false
    }

    override fun consultantEmails(): Map<String, String> {
        if (contactsDown) throw ErrorResponseException(HttpStatus.SERVICE_UNAVAILABLE)
        if (contactsBug) throw IllegalArgumentException("a bug, not an outage")
        return emails[tenants.current().value].orEmpty()
    }

    override fun consultants(): List<ConsultantContact> {
        val tenant = tenants.current().value
        val withEmail = consultantEmails().map { (sub, email) -> ConsultantContact(sub, email, phones[sub]) }
        return withEmail + withoutEmail[tenant].orEmpty().map { ConsultantContact(it, null, phones[it]) }
    }

    override fun names(subjects: Collection<String>): Map<String, DisplayName> {
        if (namesDown) throw ErrorResponseException(HttpStatus.SERVICE_UNAVAILABLE)
        return subjects.associateWith { s ->
            names[s]?.let { DisplayName(it, DisplayNameKind.PERSON) } ?: DisplayName("Utilizador removido", DisplayNameKind.REMOVED)
        }
    }
}

/** The assessment plugin's stored evaluations, per framework, as [EvaluationResults] reads them. */
class FakeEvaluations : EvaluationResults {
    val byFramework = ConcurrentHashMap<String, Evaluation>()

    /** Per assessment, for the readers that must show exactly the validated one. */
    val byAssessment = ConcurrentHashMap<UUID, Evaluation>()

    override fun latest(framework: String): Evaluation? = byFramework[framework]

    override fun of(framework: String, assessmentId: UUID): Evaluation? = byAssessment[assessmentId]
}
