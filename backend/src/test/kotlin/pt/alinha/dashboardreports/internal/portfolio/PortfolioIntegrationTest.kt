package pt.alinha.dashboardreports.internal.portfolio

import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import org.springframework.transaction.support.TransactionTemplate
import pt.alinha.core.tenant.TenantContext
import pt.alinha.dashboardreports.internal.readmodel.AssessmentWasEvaluated
import pt.alinha.dashboardreports.internal.readmodel.EvidenceWasCollected
import pt.alinha.dashboardreports.internal.readmodel.ProjectionEvent
import pt.alinha.dashboardreports.internal.readmodel.ReadModelDatabase
import pt.alinha.dashboardreports.internal.readmodel.ReadModelProjector
import pt.alinha.dashboardreports.internal.readmodel.RoadmapWasValidated
import pt.alinha.pluginapi.EvidenceOutcome
import pt.alinha.pluginapi.EvidenceStrength
import pt.alinha.pluginapi.TenantId
import java.time.Instant
import java.util.UUID
import java.util.concurrent.Executors

private const val PORTFOLIO = "/api/dashboard-reports/portfolio"
private val T0: Instant = Instant.parse("2026-11-20T10:00:00Z")

/** dashboard-reports#23: the consultant's figures, one entry per client in the token, read as each client (ADR 0010). */
@SpringBootTest(classes = [PortfolioTestApplication::class])
@AutoConfigureMockMvc
class PortfolioIntegrationTest {
    companion object {
        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) {
            ReadModelDatabase.register(registry)
            registry.add("spring.security.oauth2.resourceserver.jwt.issuer-uri") { "https://keycloak.test/realms/alinha" }
            registry.add("spring.security.oauth2.resourceserver.jwt.audiences") { "alinha-api" }
        }
    }

    @Autowired private lateinit var mvc: MockMvc
    @Autowired private lateinit var projector: ReadModelProjector
    @Autowired private lateinit var tenants: TenantContext
    @Autowired private lateinit var tx: TransactionTemplate

    private val client = TenantId(UUID.randomUUID())
    private val otherClient = TenantId(UUID.randomUUID())
    private val notMine = TenantId(UUID.randomUUID())

    /**
     * As the listeners do: the event's tenant, then a transaction. On another thread, as a listener runs: the mock web
     * environment binds a request to the test thread, where runAs is refused.
     */
    private fun deliver(tenant: TenantId, vararg events: ProjectionEvent) = Executors.newSingleThreadExecutor().use { thread ->
        thread.submit { tenants.runAs(tenant) { tx.executeWithoutResult { events.forEach(projector::apply) } } }.get()
    }

    private fun evaluated(tenant: TenantId, assessment: UUID, framework: String, at: Instant, coverage: Double?, gaps: Int?) =
        AssessmentWasEvaluated(tenant, assessment, framework, 1, at, coverage, gaps)

    private fun asConsultant(vararg clients: UUID) = mvc.get(PORTFOLIO) {
        header("Authorization", "Bearer consultant.c-${UUID.randomUUID()}.${clients.joinToString("~")}")
    }

    @Test
    fun `a consultant gets one entry per client of the token that has an evaluation, and nothing else`() {
        // Arrange
        val assessment = UUID.randomUUID()
        deliver(client, evaluated(client, assessment, "nis2-qnrcs", T0, coverage = 0.75, gaps = 4))
        deliver(notMine, evaluated(notMine, UUID.randomUUID(), "nis2-qnrcs", T0, coverage = 0.1, gaps = 40))

        // Act + Assert: otherClient has no evaluation, notMine is not in the token.
        asConsultant(client.value, otherClient.value).andExpect {
            status { isOk() }
            jsonPath("$.items.length()") { value(1) }
            jsonPath("$.items[0].tenantId") { value(client.value.toString()) }
            jsonPath("$.items[0].coverage") { value(0.75) }
            jsonPath("$.items[0].openGaps") { value(4) }
            jsonPath("$.items[0].lastAssessedAt") { value("2026-11-20T10:00:00Z") }
        }
    }

    private fun validated(tenant: TenantId, assessment: UUID, at: Instant) =
        RoadmapWasValidated(tenant, assessment, "sub-marta", at)

    @Test
    fun `an evaluated roadmap the consultant has not validated yet is a pending validation, and a known figure`() {
        deliver(client, evaluated(client, UUID.randomUUID(), "nis2-qnrcs", T0, coverage = 0.5, gaps = 2))

        asConsultant(client.value).andExpect {
            jsonPath("$.items[0].pendingValidations") { value(1) }
            jsonPath("$.items[0].unavailable") { value(org.hamcrest.Matchers.not(org.hamcrest.Matchers.hasItem("pendingValidations"))) }
        }
    }

    @Test
    fun `a validated roadmap is no longer pending`() {
        val assessment = UUID.randomUUID()
        deliver(client, evaluated(client, assessment, "nis2-qnrcs", T0, coverage = 0.5, gaps = 2), validated(client, assessment, T0.plusSeconds(60)))

        asConsultant(client.value).andExpect { jsonPath("$.items[0].pendingValidations") { value(0) } }
    }

    @Test
    fun `a validation that arrives before its evaluation still counts once the evaluation does`() {
        val assessment = UUID.randomUUID()
        deliver(client, validated(client, assessment, T0.plusSeconds(60)))
        deliver(client, evaluated(client, assessment, "nis2-qnrcs", T0, coverage = 0.5, gaps = 2))

        asConsultant(client.value).andExpect { jsonPath("$.items[0].pendingValidations") { value(0) } }
    }

    @Test
    fun `one pending validation per framework, from its latest evaluation`() {
        val nis2 = UUID.randomUUID()
        deliver(
            client,
            evaluated(client, nis2, "nis2-qnrcs", T0, coverage = 0.5, gaps = 2),
            validated(client, nis2, T0.plusSeconds(60)),
            // A second framework, evaluated and not validated yet.
            evaluated(client, UUID.randomUUID(), "soc-cmm", T0.plusSeconds(120), coverage = 0.3, gaps = 5),
            // A newer NIS2 assessment: its framework is pending again, the older validation does not cover it.
            evaluated(client, UUID.randomUUID(), "nis2-qnrcs", T0.plusSeconds(180), coverage = 0.6, gaps = 1),
        )

        asConsultant(client.value).andExpect { jsonPath("$.items[0].pendingValidations") { value(2) } }
    }

    @Test
    fun `the latest evaluation gives the figures`() {
        deliver(
            client,
            evaluated(client, UUID.randomUUID(), "nis2-qnrcs", T0, coverage = 0.4, gaps = 9),
            evaluated(client, UUID.randomUUID(), "soc-cmm", T0.plusSeconds(3600), coverage = 0.9, gaps = 1),
        )

        asConsultant(client.value).andExpect {
            jsonPath("$.items[0].coverage") { value(0.9) }
            jsonPath("$.items[0].openGaps") { value(1) }
            jsonPath("$.items[0].lastAssessedAt") { value("2026-11-20T11:00:00Z") }
        }
    }

    @Test
    fun `a figure the read models cannot know is named as unavailable, never shown as a real 0`() {
        deliver(client, evaluated(client, UUID.randomUUID(), "nis2-qnrcs", T0, coverage = null, gaps = null))

        asConsultant(client.value).andExpect {
            jsonPath("$.items[0].coverage") { value(null as Any?) }
            jsonPath("$.items[0].unavailable") { value(org.hamcrest.Matchers.containsInAnyOrder("coverage", "openGaps", "overdueActions")) }
        }
    }

    @Test
    fun `overdue actions are unavailable until roadmap due dates reach the read models`() {
        deliver(client, evaluated(client, UUID.randomUUID(), "nis2-qnrcs", T0, coverage = 0.5, gaps = 2))

        asConsultant(client.value).andExpect {
            jsonPath("$.items[0].overdueActions") { value(0) }
            jsonPath("$.items[0].unavailable") { value(org.hamcrest.Matchers.containsInAnyOrder("overdueActions")) }
        }
    }

    private fun check(tenant: TenantId, outcome: EvidenceOutcome, at: Instant = T0) = EvidenceWasCollected(
        tenant, "external-surface", UUID.randomUUID(), setOf("PR.DS-02"), outcome, EvidenceStrength.TECHNICALLY_VERIFIED, at,
    )

    @Test
    fun `the failed checks of the latest run are counted, earlier runs are history`() {
        deliver(
            client,
            evaluated(client, UUID.randomUUID(), "nis2-qnrcs", T0, coverage = 0.5, gaps = 2),
            check(client, EvidenceOutcome.NOT_SATISFIED, T0.minusSeconds(3600)),
            check(client, EvidenceOutcome.NOT_SATISFIED),
            check(client, EvidenceOutcome.SATISFIED),
        )

        asConsultant(client.value).andExpect { jsonPath("$.items[0].failedChecks") { value(1) } }
    }

    @Test
    fun `a client with failed checks and no evaluation has an entry, with no assessment figures`() {
        deliver(client, check(client, EvidenceOutcome.NOT_SATISFIED))
        deliver(otherClient, check(otherClient, EvidenceOutcome.SATISFIED))
        deliver(notMine, check(notMine, EvidenceOutcome.NOT_SATISFIED))

        asConsultant(client.value, otherClient.value).andExpect {
            jsonPath("$.items.length()") { value(1) }
            jsonPath("$.items[0].tenantId") { value(client.value.toString()) }
            jsonPath("$.items[0].failedChecks") { value(1) }
            jsonPath("$.items[0].coverage") { value(null as Any?) }
            jsonPath("$.items[0].lastAssessedAt") { value(null as Any?) }
            jsonPath("$.items[0].pendingValidations") { value(0) }
            jsonPath("$.items[0].unavailable") { value(org.hamcrest.Matchers.containsInAnyOrder("openGaps", "overdueActions")) }
        }
    }

    @Test
    fun `a consultant without clients gets an empty portfolio`() {
        mvc.get(PORTFOLIO) { header("Authorization", "Bearer consultant.c-1.") }.andExpect {
            status { isOk() }
            jsonPath("$.items.length()") { value(0) }
        }
    }

    @Test
    fun `the client's people cannot read the portfolio`() {
        deliver(client, evaluated(client, UUID.randomUUID(), "nis2-qnrcs", T0, coverage = 0.5, gaps = 2))

        for (role in listOf("responsible", "analyst")) {
            mvc.get(PORTFOLIO) { header("Authorization", "Bearer $role.u-1.${client.value}") }
                .andExpect { status { isForbidden() } }
        }
    }

    @Test
    fun `an organization header cannot narrow or widen the portfolio`() {
        deliver(client, evaluated(client, UUID.randomUUID(), "nis2-qnrcs", T0, coverage = 0.5, gaps = 2))
        deliver(notMine, evaluated(notMine, UUID.randomUUID(), "nis2-qnrcs", T0, coverage = 0.1, gaps = 40))

        mvc.get(PORTFOLIO) {
            header("Authorization", "Bearer consultant.c-1.${client.value}")
            header("X-Alinha-Tenant", notMine.value)
        }.andExpect {
            status { isOk() }
            jsonPath("$.items.length()") { value(1) }
            jsonPath("$.items[0].tenantId") { value(client.value.toString()) }
        }
    }

    @Test
    fun `without a token the portfolio is refused`() {
        mvc.get(PORTFOLIO).andExpect { status { isUnauthorized() } }
    }
}
