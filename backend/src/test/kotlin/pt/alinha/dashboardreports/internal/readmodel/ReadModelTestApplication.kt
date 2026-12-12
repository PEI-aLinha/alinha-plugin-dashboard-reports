package pt.alinha.dashboardreports.internal.readmodel

import org.springframework.boot.SpringBootConfiguration
import org.springframework.boot.autoconfigure.EnableAutoConfiguration
import org.springframework.boot.persistence.autoconfigure.EntityScan
import org.springframework.context.annotation.Import
import org.springframework.core.io.ClassPathResource
import org.springframework.data.jpa.repository.config.EnableJpaRepositories
import org.springframework.test.context.DynamicPropertyRegistry
import org.testcontainers.postgresql.PostgreSQLContainer
import pt.alinha.core.tenant.internal.AsyncListenersConfig
import pt.alinha.core.tenant.internal.HibernateTenantResolver
import pt.alinha.core.tenant.internal.JwtTenantContext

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
    pt.alinha.dashboardreports.internal.history.ScoreSnapshots::class,
)
class ReadModelTestApplication

object ReadModelDatabase {
    val postgres: PostgreSQLContainer = PostgreSQLContainer("postgres:17").apply { start() }

    fun register(registry: DynamicPropertyRegistry) {
        registry.add("spring.datasource.url", postgres::getJdbcUrl)
        registry.add("spring.datasource.username", postgres::getUsername)
        registry.add("spring.datasource.password", postgres::getPassword)
        registry.add("spring.jpa.hibernate.ddl-auto") { "validate" }
        registry.add("spring.jpa.open-in-view") { "false" }
        registry.add("spring.flyway.locations") { "classpath:db/migration" }
        // The report labels each framework with the catalogue's own title (dashboard-reports#5).
        registry.add("alinha.frameworks.dir") { ClassPathResource("frameworks").file.absolutePath }
    }
}
