package pt.alinha.dashboardreports.internal.portfolio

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
import pt.alinha.assessment.api.AssessmentApi
import pt.alinha.assessment.api.RoadmapActionSummary
import pt.alinha.assessment.api.RoadmapDeadlines
import pt.alinha.core.access.internal.AccessWebConfig
import pt.alinha.core.access.internal.RequiresPermissionInterceptor
import pt.alinha.core.access.internal.RolePermissionRegistry
import pt.alinha.core.access.internal.SecurityConfig
import pt.alinha.core.identity.DisplayName
import pt.alinha.core.identity.DisplayNameKind
import pt.alinha.core.identity.UserDirectory
import pt.alinha.core.registry.PluginRegistry
import pt.alinha.core.tenant.TenantContext
import pt.alinha.core.tenant.internal.AssignedTenantReader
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
import pt.alinha.dashboardreports.internal.web.PortfolioController
import pt.alinha.dashboardreports.internal.web.PortfolioProblems
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/**
 * The portfolio endpoint with the core's real RBAC, tenant resolution, tenant filter and [AssignedTenantReader]; only
 * the JWT decoder is a fake. Token value: `<role>.<sub>.<tenant>[~<tenant>...]` (`~` because a bearer token cannot
 * hold a comma): a consultant's tenants go in its `tenants` claim, anyone else's single tenant in `tenant_id`.
 */
@SpringBootConfiguration
@EnableAutoConfiguration
@EntityScan(basePackageClasses = [AssessmentSummaryEntity::class])
@EnableJpaRepositories(basePackageClasses = [AssessmentSummaryRepository::class])
@Import(
    SecurityConfig::class, AccessWebConfig::class, RequiresPermissionInterceptor::class,
    RolePermissionRegistry::class, PluginRegistry::class,
    TenantWebConfig::class, TenantResolutionInterceptor::class, JwtTenantContext::class,
    HibernateTenantResolver::class, CorrelationIdFilter::class, ScopedCorrelationContext::class, AssignedTenantReader::class,
    DashboardReportsPlugin::class, ReadModelProjector::class, ComplianceSummaryQuery::class,
    PortfolioQuery::class, PortfolioController::class, PortfolioProblems::class,
    pt.alinha.dashboardreports.internal.history.ScoreSnapshots::class,
)
class PortfolioTestApplication {
    /** Assessment's api, as the roadmaps of each client answer it; [FakeAssessmentApi.down] makes it fail. */
    @Bean fun assessmentApi(tenants: TenantContext) = FakeAssessmentApi(tenants)

    /** The core's names, one entry per `sub`; [FakeUserDirectory.down] makes it fail as the identity provider does. */
    @Bean fun userDirectory() = FakeUserDirectory()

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
}

class FakeAssessmentApi(private val tenants: TenantContext) : AssessmentApi {
    val byTenant = ConcurrentHashMap<UUID, RoadmapDeadlines>()
    @Volatile var down = false

    override fun roadmapDeadlines(): RoadmapDeadlines {
        if (down) throw IllegalStateException("the roadmap could not be read")
        return byTenant[tenants.current().value] ?: RoadmapDeadlines.NONE
    }

    override fun roadmapActions(framework: String): List<RoadmapActionSummary> = emptyList()
}

class FakeUserDirectory : UserDirectory {
    val names = ConcurrentHashMap<String, String>()
    @Volatile var down = false

    override fun names(subjects: Collection<String>): Map<String, DisplayName> {
        if (down) throw ErrorResponseException(HttpStatus.SERVICE_UNAVAILABLE)
        return subjects.associateWith { s ->
            names[s]?.let { DisplayName(it, DisplayNameKind.PERSON) } ?: DisplayName("Utilizador removido", DisplayNameKind.REMOVED)
        }
    }
}
