package pt.alinha.dashboardreports.internal.readmodel

import org.springframework.boot.SpringBootConfiguration
import org.springframework.boot.autoconfigure.EnableAutoConfiguration
import org.springframework.boot.persistence.autoconfigure.EntityScan
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Import
import org.springframework.data.jpa.repository.config.EnableJpaRepositories
import org.springframework.test.context.DynamicPropertyRegistry
import org.testcontainers.postgresql.PostgreSQLContainer
import pt.alinha.core.compliance.ControlEvaluation
import pt.alinha.core.compliance.ControlStatus
import pt.alinha.core.compliance.Evaluation
import pt.alinha.core.compliance.EvaluationResults
import pt.alinha.core.compliance.Gap
import pt.alinha.core.compliance.GapReason
import pt.alinha.core.tenant.TenantContext
import pt.alinha.core.tenant.internal.AsyncListenersConfig
import pt.alinha.core.tenant.internal.HibernateTenantResolver
import pt.alinha.core.tenant.internal.JwtTenantContext
import pt.alinha.pluginapi.TenantId
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/**
 * The read models on PostgreSQL, with the core's real tenant filter (Hibernate `@TenantId`) and the core's async
 * listener setup, so the listeners run as in the app.
 */
@SpringBootConfiguration
@EnableAutoConfiguration
@EntityScan(basePackageClasses = [AssessmentSummaryEntity::class])
@EnableJpaRepositories(basePackageClasses = [AssessmentSummaryRepository::class])
@Import(
    JwtTenantContext::class, HibernateTenantResolver::class, AsyncListenersConfig::class,
    ReadModelProjector::class, ProjectionReplay::class, ComplianceSummaryQuery::class, ReadModelListeners::class,
)
class ReadModelTestApplication {
    @Bean fun evaluationResults(tenants: TenantContext) = FakeEvaluationResults(tenants)
}

/** The assessment plugin's stored evaluations, per tenant, read for the current tenant only as the real one is. */
class FakeEvaluationResults(private val tenants: TenantContext) : EvaluationResults {
    private val byTenant = ConcurrentHashMap<UUID, List<Evaluation>>()

    fun store(tenant: TenantId, evaluation: Evaluation) {
        byTenant.merge(tenant.value, listOf(evaluation)) { old, new -> old + new }
    }

    override fun latest(framework: String): Evaluation? =
        byTenant[tenants.current().value].orEmpty().lastOrNull { it.framework == framework }
}

/** An evaluation with [gaps] controls in gap out of 10, and the given [coverage]. */
fun evaluation(framework: String, catalogueVersion: Int, coverage: Double, gaps: Int): Evaluation {
    val controls = (1..10).map { i ->
        val gap = i <= gaps
        ControlEvaluation("C-$i", "basic", if (gap) ControlStatus.GAP else ControlStatus.COMPLIANT, "C", if (gap) GapReason.ANSWERED_NO else null)
    }
    return Evaluation(
        engineVersion = "controls-test", currentLevel = null, targetLevel = "basic", coverage = coverage,
        controls = controls, framework = framework, catalogueVersion = catalogueVersion, domains = emptyList(),
        gaps = controls.filter { it.status != ControlStatus.COMPLIANT }
            .map { Gap(it.controlId, emptyList(), it.level, it.status, it.reason!!) },
    )
}

object ReadModelDatabase {
    val postgres: PostgreSQLContainer = PostgreSQLContainer("postgres:17").apply { start() }

    fun register(registry: DynamicPropertyRegistry) {
        registry.add("spring.datasource.url", postgres::getJdbcUrl)
        registry.add("spring.datasource.username", postgres::getUsername)
        registry.add("spring.datasource.password", postgres::getPassword)
        registry.add("spring.jpa.hibernate.ddl-auto") { "validate" }
        registry.add("spring.jpa.open-in-view") { "false" }
        registry.add("spring.flyway.locations") { "classpath:db/migration" }
    }
}
