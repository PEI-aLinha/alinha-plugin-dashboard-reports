package pt.alinha.dashboardreports.internal.traceability

import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import pt.alinha.assessment.api.RoadmapActionSummary
import pt.alinha.core.tenant.TenantContext
import java.time.LocalDate
import java.util.UUID

private const val TRACE = "/api/dashboard-reports/traceability/nis2-qnrcs"

@SpringBootTest(classes = [TraceabilityTestApplication::class])
@AutoConfigureMockMvc
class TraceabilityIntegrationTest {
    companion object {
        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) = TraceabilityDatabase.register(registry)
    }

    @Autowired private lateinit var mvc: MockMvc
    @Autowired private lateinit var results: FakeControlResults
    @Autowired private lateinit var assessment: FakeRoadmapAssessmentApi
    @Autowired private lateinit var tenants: TenantContext

    private val client = UUID.randomUUID()
    private val other = UUID.randomUUID()

    @BeforeEach
    fun evaluatedClient() {
        results.context = tenants
        assessment.context = tenants
        assessment.byTenant[client] = listOf(
            RoadmapActionSummary(UUID.randomUUID(), "CTRL-C", "Testar a recuperação das cópias", "todo", LocalDate.of(2027, 1, 31)),
        )
        assessment.byTenant[other] = listOf(
            RoadmapActionSummary(UUID.randomUUID(), "CTRL-C", "Ação de outro cliente", "todo", null),
        )
        // REQ-1 (CTRL-A, CTRL-B) compliant; REQ-2 (CTRL-B, CTRL-C) a gap through CTRL-C.
        results.byTenant[client] = EvaluatedControls(
            1, "controls-2026.11-v1",
            mapOf(
                "CTRL-A" to ControlOutcome("compliant", null),
                "CTRL-B" to ControlOutcome("compliant", null),
                "CTRL-C" to ControlOutcome("gap", "ANSWERED_NO"),
            ),
        )
        // The other client is evaluated too, with the opposite result: isolation, not just "no data".
        results.byTenant[other] = EvaluatedControls(
            1, "controls-2026.11-v1",
            mapOf(
                "CTRL-A" to ControlOutcome("gap", "ANSWERED_UNKNOWN"),
                "CTRL-B" to ControlOutcome("compliant", null),
                "CTRL-C" to ControlOutcome("compliant", null),
            ),
        )
    }

    private fun asConsultant(path: String, tenant: UUID = client) = mvc.get(path) {
        header("Authorization", "Bearer consultant.${UUID.randomUUID()}.$tenant")
        header("X-Alinha-Tenant", tenant)
    }

    @Test
    fun `the consultant sees the client's gaps under each requirement`() {
        asConsultant(TRACE).andExpect {
            status { isOk() }
            jsonPath("$.evaluated") { value(true) }
            jsonPath("$.catalogueVersion") { value(1) }
            jsonPath("$.requirements[0].id") { value("REQ-1") }
            jsonPath("$.requirements[0].status") { value("compliant") }
            jsonPath("$.requirements[1].status") { value("gap") }
            jsonPath("$.requirements[1].controls[1].reason") { value("ANSWERED_NO") }
        }
    }

    @Test
    fun `a control with a gap shows its roadmap actions, and never another client's`() {
        asConsultant(TRACE).andExpect {
            status { isOk() }
            jsonPath("$.requirements[1].controls[1].id") { value("CTRL-C") }
            jsonPath("$.requirements[1].controls[1].actions.length()") { value(1) }
            jsonPath("$.requirements[1].controls[1].actions[0].title") { value("Testar a recuperação das cópias") }
            jsonPath("$.requirements[1].controls[1].actions[0].status") { value("todo") }
            jsonPath("$.requirements[1].controls[1].actions[0].dueDate") { value("2027-01-31") }
            content { string(org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsString("Ação de outro cliente"))) }
        }
    }

    @Test
    fun `another client of the same consultant has its own results`() {
        asConsultant(TRACE, tenant = other).andExpect {
            status { isOk() }
            jsonPath("$.requirements[0].status") { value("gap") }
            jsonPath("$.requirements[0].controls[0].reason") { value("ANSWERED_UNKNOWN") }
            jsonPath("$.requirements[1].status") { value("compliant") }
        }
    }

    @Test
    fun `a client with no evaluation has no statuses`() {
        asConsultant(TRACE, tenant = UUID.randomUUID()).andExpect {
            status { isOk() }
            jsonPath("$.evaluated") { value(false) }
            jsonPath("$.requirements[0].status") { doesNotExist() }
        }
    }

    @Test
    fun `only gaps and one requirement`() {
        asConsultant("$TRACE?onlyGaps=true").andExpect {
            jsonPath("$.requirements.length()") { value(1) }
            jsonPath("$.requirements[0].id") { value("REQ-2") }
        }
        asConsultant("$TRACE/requirements/REQ-2").andExpect {
            status { isOk() }
            jsonPath("$.controls[0].id") { value("CTRL-B") }
        }
    }

    @Test
    fun `the client's own people cannot open the consultant's view`() {
        for (role in listOf("responsible", "analyst")) {
            mvc.get(TRACE) { header("Authorization", "Bearer $role.${UUID.randomUUID()}.$client") }
                .andExpect { status { isForbidden() } }
        }
    }

    @Test
    fun `a consultant must name the client, and only an assigned one`() {
        mvc.get(TRACE) { header("Authorization", "Bearer consultant.${UUID.randomUUID()}.$client") }
            .andExpect { status { isBadRequest() } }
        mvc.get(TRACE) {
            header("Authorization", "Bearer consultant.${UUID.randomUUID()}.$client")
            header("X-Alinha-Tenant", other)
        }.andExpect { status { isForbidden() } }
    }

    @Test
    fun `an unknown framework or requirement is a 404 with its code`() {
        asConsultant("/api/dashboard-reports/traceability/gdpr").andExpect {
            status { isNotFound() }
            jsonPath("$.code") { value("FRAMEWORK_NOT_FOUND") }
        }
        asConsultant("$TRACE/requirements/REQ-9").andExpect {
            status { isNotFound() }
            jsonPath("$.code") { value("REQUIREMENT_NOT_FOUND") }
        }
    }
}
