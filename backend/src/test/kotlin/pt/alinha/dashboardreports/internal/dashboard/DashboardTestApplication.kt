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
import pt.alinha.dashboardreports.internal.readmodel.ReadModelProjector
import pt.alinha.dashboardreports.internal.web.ClientDashboardController
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/**
 * The dashboard endpoint with the core's real RBAC, tenant resolution and tenant filter; the JWT decoder and the two
 * identity-provider reads are fakes. Token value: `<role>.<sub>.<tenant>[~<tenant>...]`, as in the portfolio tests.
 */
@SpringBootConfiguration
@EnableAutoConfiguration
@EntityScan(basePackageClasses = [AssessmentSummaryEntity::class])
@EnableJpaRepositories(basePackageClasses = [AssessmentSummaryRepository::class])
@Import(
    SecurityConfig::class, AccessWebConfig::class, RequiresPermissionInterceptor::class,
    RolePermissionRegistry::class, PluginRegistry::class,
    TenantWebConfig::class, TenantResolutionInterceptor::class, JwtTenantContext::class,
    HibernateTenantResolver::class, CorrelationIdFilter::class, ScopedCorrelationContext::class,
    DashboardReportsPlugin::class, ReadModelProjector::class, ClientDashboardQuery::class, ClientDashboardController::class,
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

    @Bean fun identity(tenants: TenantContext) = FakeIdentity(tenants)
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
