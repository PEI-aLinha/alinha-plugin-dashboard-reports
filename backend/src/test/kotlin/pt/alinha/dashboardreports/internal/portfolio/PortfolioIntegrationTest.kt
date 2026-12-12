package pt.alinha.dashboardreports.internal.portfolio

import com.jayway.jsonpath.JsonPath
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import pt.alinha.assessment.api.RoadmapDeadlines
import java.time.LocalDate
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
import pt.alinha.dashboardreports.internal.readmodel.EvidenceWasWithdrawn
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
    @Autowired private lateinit var assessment: FakeAssessmentApi
    @Autowired private lateinit var directory: FakeUserDirectory

    @BeforeEach
    fun resetFakes() {
        assessment.byTenant.clear(); assessment.down = false
        directory.names.clear(); directory.down = false
    }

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
            jsonPath("$.items[0].unavailable") { value(org.hamcrest.Matchers.containsInAnyOrder("coverage", "openGaps")) }
        }
    }

    @Test
    fun `overdue actions, the next date and its owner come from assessment's api, read as each client`() {
        deliver(client, evaluated(client, UUID.randomUUID(), "nis2-qnrcs", T0, coverage = 0.5, gaps = 2))
        deliver(otherClient, evaluated(otherClient, UUID.randomUUID(), "nis2-qnrcs", T0, coverage = 0.4, gaps = 3))
        assessment.byTenant[client.value] = RoadmapDeadlines(3, LocalDate.of(2026, 11, 2), "sub-rita")
        assessment.byTenant[otherClient.value] = RoadmapDeadlines(0, LocalDate.of(2027, 1, 9), null)
        directory.names["sub-rita"] = "Rita Costa"

        val body = asConsultant(client.value, otherClient.value).andExpect { status { isOk() } }
            .andReturn().response.contentAsString
        val items = JsonPath.read<List<Map<String, Any?>>>(body, "$.items").associateBy { it["tenantId"] }
        assertThat(items).hasSize(2)
        val mine = items.getValue(client.value.toString())
        assertThat(mine["overdueActions"]).isEqualTo(3)
        assertThat(mine["nextDueOn"]).isEqualTo("2026-11-02")
        assertThat(mine["ownerName"]).isEqualTo("Rita Costa")
        assertThat(mine["unavailable"] as List<*>).isEmpty()
        val other = items.getValue(otherClient.value.toString())
        assertThat(other["overdueActions"]).isEqualTo(0)
        assertThat(other["nextDueOn"]).isEqualTo("2027-01-09")
        assertThat(other["ownerName"]).isNull()
    }

    @Test
    fun `an owner whose name cannot be read is left out, with the count and date kept`() {
        deliver(client, evaluated(client, UUID.randomUUID(), "nis2-qnrcs", T0, coverage = 0.5, gaps = 2))
        assessment.byTenant[client.value] = RoadmapDeadlines(1, LocalDate.of(2026, 11, 2), "sub-gone")

        // An account the directory no longer knows is not named.
        asConsultant(client.value).andExpect {
            jsonPath("$.items[0].overdueActions") { value(1) }
            jsonPath("$.items[0].nextDueOn") { value("2026-11-02") }
            jsonPath("$.items[0].ownerName") { value(null as Any?) }
        }

        // The identity provider is down: the portfolio still answers.
        directory.names["sub-gone"] = "Rui Gomes"
        directory.down = true
        asConsultant(client.value).andExpect {
            status { isOk() }
            jsonPath("$.items[0].overdueActions") { value(1) }
            jsonPath("$.items[0].ownerName") { value(null as Any?) }
        }
    }

    @Test
    fun `overdue actions are unavailable when assessment cannot answer, never a real 0`() {
        deliver(client, evaluated(client, UUID.randomUUID(), "nis2-qnrcs", T0, coverage = 0.5, gaps = 2))
        assessment.down = true

        asConsultant(client.value).andExpect {
            status { isOk() }
            jsonPath("$.items[0].overdueActions") { value(0) }
            jsonPath("$.items[0].nextDueOn") { value(null as Any?) }
            jsonPath("$.items[0].unavailable") { value(org.hamcrest.Matchers.containsInAnyOrder("overdueActions")) }
        }
    }

    @Test
    fun `an organization header or another client's deadlines never reach this client`() {
        deliver(client, evaluated(client, UUID.randomUUID(), "nis2-qnrcs", T0, coverage = 0.5, gaps = 2))
        assessment.byTenant[notMine.value] = RoadmapDeadlines(9, LocalDate.of(2020, 1, 1), "sub-x")

        asConsultant(client.value).andExpect { jsonPath("$.items[0].overdueActions") { value(0) } }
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
    fun `failed checks of a provider that withdrew its evidence are not counted until it collects again`() {
        deliver(
            client,
            evaluated(client, UUID.randomUUID(), "nis2-qnrcs", T0, coverage = 0.5, gaps = 2),
            check(client, EvidenceOutcome.NOT_SATISFIED),
            EvidenceWasWithdrawn(client, "external-surface", T0.plusSeconds(60)),
        )

        asConsultant(client.value).andExpect { jsonPath("$.items[0].failedChecks") { value(0) } }

        deliver(client, check(client, EvidenceOutcome.NOT_SATISFIED, T0.plusSeconds(120)))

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
            jsonPath("$.items[0].unavailable") { value(org.hamcrest.Matchers.containsInAnyOrder("openGaps")) }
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

    @Test
    fun `the portfolio pages through clients ordered by id, and is the plain summary without parameters`() {
        val clients = (1..3).map { TenantId(UUID.randomUUID()) }
        clients.forEach { deliver(it, evaluated(it, UUID.randomUUID(), "nis2-qnrcs", T0, coverage = 0.5, gaps = 1)) }
        val ids = clients.map { it.value }.sorted().map { it.toString() } // UUID order, as the summary sorts
        val token = clients.map { it.value }.toTypedArray()

        asConsultant(*token).andExpect { jsonPath("$.items.length()") { value(3) }; jsonPath("$.total") { doesNotExist() } }
        mvc.get("$PORTFOLIO?page=0&pageSize=2") { header("Authorization", "Bearer consultant.c-1.${token.joinToString("~")}") }.andExpect {
            status { isOk() }
            jsonPath("$.total") { value(3) }
            jsonPath("$.pageSize") { value(2) }
            jsonPath("$.items[0].tenantId") { value(ids[0]) }
            jsonPath("$.items[1].tenantId") { value(ids[1]) }
        }
        mvc.get("$PORTFOLIO?page=1&pageSize=2") { header("Authorization", "Bearer consultant.c-1.${token.joinToString("~")}") }.andExpect {
            jsonPath("$.items.length()") { value(1) }
            jsonPath("$.items[0].tenantId") { value(ids[2]) }
        }
        mvc.get("$PORTFOLIO?page=4") { header("Authorization", "Bearer consultant.c-1.${token.joinToString("~")}") }.andExpect {
            jsonPath("$.items.length()") { value(0) }
            jsonPath("$.total") { value(3) }
        }
    }

    @Test
    fun `a bad page is a 400 and the clients' people stay refused when paging`() {
        mvc.get("$PORTFOLIO?page=-1") { header("Authorization", "Bearer consultant.c-1.") }.andExpect { status { isBadRequest() } }
        mvc.get("$PORTFOLIO?pageSize=101") { header("Authorization", "Bearer consultant.c-1.") }.andExpect { status { isBadRequest() } }
        mvc.get("$PORTFOLIO?page=0") { header("Authorization", "Bearer responsible.u-1.${client.value}") }.andExpect { status { isForbidden() } }
    }
}
