package pt.alinha.dashboardreports.internal.report

import org.apache.pdfbox.Loader
import org.apache.pdfbox.text.PDFTextStripper
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.http.HttpHeaders.CONTENT_DISPOSITION
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.MvcResult
import org.springframework.test.web.servlet.ResultActionsDsl
import org.springframework.test.web.servlet.get
import org.springframework.transaction.support.TransactionTemplate
import pt.alinha.core.tenant.TenantContext
import pt.alinha.dashboardreports.internal.dashboard.DashboardTestApplication
import pt.alinha.dashboardreports.internal.dashboard.FakeOrganizations
import pt.alinha.dashboardreports.internal.dashboard.FakeIdentity
import pt.alinha.dashboardreports.internal.readmodel.AssessmentWasEvaluated
import pt.alinha.dashboardreports.internal.readmodel.ProjectionEvent
import pt.alinha.dashboardreports.internal.readmodel.ReadModelDatabase
import pt.alinha.dashboardreports.internal.readmodel.ReadModelProjector
import pt.alinha.dashboardreports.internal.readmodel.RoadmapWasValidated
import pt.alinha.pluginapi.TenantId
import java.time.Instant
import java.util.UUID
import java.util.concurrent.Executors

private const val EXPORT = "/api/dashboard-reports/export"
private val T0: Instant = Instant.parse("2026-11-20T10:00:00Z")
private val VALIDATED_AT: Instant = Instant.parse("2026-12-02T15:30:00Z")

/**
 * dashboard-reports#5 (`GET /api/dashboard-reports/export`, US17): refused until the consultant validates, then a PDF
 * with the current organization's approved results, naming who validated, and audited.
 */
@SpringBootTest(classes = [DashboardTestApplication::class])
@AutoConfigureMockMvc
class ReportIntegrationTest {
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
    @Autowired private lateinit var identity: FakeIdentity
    @Autowired private lateinit var organizations: FakeOrganizations
    @Autowired private lateinit var jdbc: JdbcTemplate

    private val client = TenantId(UUID.randomUUID())
    private val other = TenantId(UUID.randomUUID())
    private val validator = "sub-ana"

    @BeforeEach
    fun resetIdentity() {
        identity.reset()
        organizations.names.clear()
    }

    /** As the listeners do, on another thread: the event's tenant, then a transaction. */
    private fun deliver(tenant: TenantId, vararg events: ProjectionEvent) = Executors.newSingleThreadExecutor().use { thread ->
        thread.submit { tenants.runAs(tenant) { tx.executeWithoutResult { events.forEach(projector::apply) } } }.get()
    }

    private fun evaluated(
        assessment: UUID, framework: String = "nis2-qnrcs", version: Int = 1, at: Instant = T0,
        tenant: TenantId = client,
    ) = AssessmentWasEvaluated(tenant, assessment, framework, version, at, coverage = 0.66, openGaps = 4, engineVersion = "controls-1")

    private fun validated(
        assessment: UUID, at: Instant = VALIDATED_AT, tenant: TenantId = client, by: String = validator,
    ) = RoadmapWasValidated(tenant, assessment, by, at)

    /** An evaluated and validated framework of [tenant], ready to be in its report. */
    private fun approved(tenant: TenantId = client, version: Int = 1): UUID {
        val assessment = UUID.randomUUID()
        deliver(tenant, evaluated(assessment, version = version, tenant = tenant), validated(assessment, tenant = tenant))
        return assessment
    }

    private fun request(role: String, sub: String, tenant: TenantId, tenantHeader: TenantId? = null): ResultActionsDsl =
        mvc.get(EXPORT) {
            header("Authorization", "Bearer $role.$sub.${tenant.value}")
            if (tenantHeader != null) header("X-Alinha-Tenant", tenantHeader.value.toString())
        }

    private fun asResponsible(tenant: TenantId = client) = request("responsible", "r-1", tenant)

    /** The page count and the text of the PDF the export answered; fails when it is not a readable PDF. */
    private fun pdf(): Pair<Int, String> {
        val result: MvcResult = asResponsible().andExpect { status { isOk() } }.andReturn()
        val response = result.response
        assertThat(response.contentType).isEqualTo("application/pdf")
        assertThat(response.getHeader(CONTENT_DISPOSITION)).contains("relatorio-de-conformidade.pdf")
        return Loader.loadPDF(response.contentAsByteArray).use { document ->
            document.numberOfPages to PDFTextStripper().getText(document)
        }
    }

    private fun auditRows(tenant: TenantId): List<Map<String, Any?>> = jdbc.queryForList(
        "select action, entity_type, entity_id, actor, details from audit.audit_event where tenant_id = ?", tenant.value,
    )

    @Test
    fun `before the consultant validates, the export is refused and nothing is audited`() {
        deliver(client, evaluated(UUID.randomUUID()))

        asResponsible().andExpect {
            status { isConflict() }
            jsonPath("$.code") { value("REPORT_NOT_VALIDATED") }
        }
        assertThat(auditRows(client)).isEmpty()
    }

    @Test
    fun `an organization with no assessment at all gets the same refusal`() {
        asResponsible().andExpect { status { isConflict() } }
    }

    @Test
    fun `after validation the PDF names the organization, the catalogue version, the validation date and who validated`() {
        approved(version = 2)
        organizations.names[client.value] = "Câmara Municipal de Águeda"
        identity.names[validator] = "Conceição Sá"

        val (pages, text) = pdf()

        assertThat(pages).isBetween(1, 10)
        assertThat(text)
            .contains("aLinha")
            .contains("Câmara Municipal de Águeda")
            .contains("NIS2 test catalogue v2")
            .contains("Versão 2 do catálogo")
            .contains("02/12/2026")
            .contains("Conceição Sá")
    }

    @Test
    fun `the export is audited, with the actor who took the copy and the frameworks it carried`() {
        approved()

        pdf()

        val row = auditRows(client).single()
        assertThat(row["action"]).isEqualTo("report.export")
        assertThat(row["entity_type"]).isEqualTo("report")
        assertThat(row["entity_id"]).isEqualTo(client.value.toString())
        assertThat(row["actor"]).isEqualTo("r-1")
        assertThat(row["details"].toString()).contains("nis2-qnrcs")
    }

    @Test
    fun `only the current organization's data is exported, and the analyst never gets it`() {
        approved(tenant = client, version = 2)
        approved(tenant = other, version = 1)
        organizations.names[client.value] = "Empresa A"
        organizations.names[other.value] = "Empresa B"
        identity.names[validator] = "Ana Sousa"

        val (_, mine) = pdf()
        assertThat(mine).contains("Empresa A", "NIS2 test catalogue v2").doesNotContain("Empresa B", "NIS2 test catalogue v1")

        // The same account, pointed at the other organization: that organization's own report, never a mixture.
        val theirs = request("responsible", "r-1", other).andExpect { status { isOk() } }.andReturn().response.contentAsByteArray
        assertThat(textOf(theirs)).contains("Empresa B", "NIS2 test catalogue v1").doesNotContain("Empresa A")

        request("analyst", "a-1", client).andExpect { status { isForbidden() } }
    }

    @Test
    fun `a consultant exports a client of their portfolio, never another organization or another client's data`() {
        approved()
        organizations.names[client.value] = "Empresa A"

        request("consultant", "c-1", client, tenantHeader = client).andExpect { status { isOk() } }
        request("consultant", "c-1", client, tenantHeader = other).andExpect { status { isForbidden() } }
        assertThat(auditRows(client)).singleElement().satisfies({ assertThat(it["actor"]).isEqualTo("c-1") })
        assertThat(auditRows(other)).isEmpty()
    }

    @Test
    fun `a newer evaluation still under review never reaches the report`() {
        approved(version = 1)
        // Submitted again and evaluated after the validation: the read model keeps it out until it is validated too.
        deliver(client, evaluated(UUID.randomUUID(), version = 2, at = T0.plusSeconds(7200)))

        val (_, text) = pdf()
        assertThat(text).contains("NIS2 test catalogue v1").doesNotContain("NIS2 test catalogue v2")
    }

    @Test
    fun `when the identity provider fails the report still goes out, saying the name is unavailable`() {
        approved()
        identity.namesDown = true

        val (_, text) = pdf()
        assertThat(text).contains("Nome indisponível")
    }

    private fun textOf(pdf: ByteArray): String = Loader.loadPDF(pdf).use { PDFTextStripper().getText(it) }
}
