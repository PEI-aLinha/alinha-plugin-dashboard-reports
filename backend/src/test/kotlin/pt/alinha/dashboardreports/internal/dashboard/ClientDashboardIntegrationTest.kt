package pt.alinha.dashboardreports.internal.dashboard

import org.assertj.core.api.Assertions.assertThatThrownBy
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.ResultActionsDsl
import org.springframework.test.web.servlet.get
import org.springframework.transaction.support.TransactionTemplate
import pt.alinha.core.compliance.ControlEvaluation
import pt.alinha.core.compliance.ControlStatus
import pt.alinha.core.compliance.Evaluation
import pt.alinha.core.tenant.TenantContext
import pt.alinha.dashboardreports.internal.readmodel.AssessmentWasEvaluated
import pt.alinha.dashboardreports.internal.readmodel.ConsultantWasAssigned
import pt.alinha.dashboardreports.internal.readmodel.EvidenceWasCollected
import pt.alinha.dashboardreports.internal.readmodel.ProjectionEvent
import pt.alinha.dashboardreports.internal.readmodel.EvidenceWasWithdrawn
import pt.alinha.dashboardreports.internal.readmodel.ReadModelDatabase
import pt.alinha.dashboardreports.internal.readmodel.ReadModelProjector
import pt.alinha.dashboardreports.internal.readmodel.RoadmapWasValidated
import pt.alinha.pluginapi.EvidenceOutcome
import pt.alinha.pluginapi.EvidenceOutcome.NOT_SATISFIED
import pt.alinha.pluginapi.EvidenceOutcome.SATISFIED
import pt.alinha.pluginapi.EvidenceStrength
import pt.alinha.pluginapi.TenantId
import java.time.Instant
import java.util.UUID
import java.util.concurrent.Executors

private const val SUMMARY = "/api/dashboard-reports/summary"
private val T0: Instant = Instant.parse("2026-11-20T10:00:00Z")

/** dashboard-reports#4: `GET /api/dashboard-reports/summary` as the contract (`getDashboardSummary`) describes it. */
@SpringBootTest(classes = [DashboardTestApplication::class])
@AutoConfigureMockMvc
class ClientDashboardIntegrationTest {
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
    @Autowired private lateinit var evaluations: FakeEvaluations

    private val client = TenantId(UUID.randomUUID())
    private val other = TenantId(UUID.randomUUID())

    @BeforeEach
    fun resetIdentity() {
        identity.reset()
        evaluations.byFramework.clear()
        evaluations.byAssessment.clear()
    }

    /** As the listeners do, on another thread: the event's tenant, then a transaction. */
    private fun deliver(tenant: TenantId, vararg events: ProjectionEvent) = Executors.newSingleThreadExecutor().use { thread ->
        thread.submit { tenants.runAs(tenant) { tx.executeWithoutResult { events.forEach(projector::apply) } } }.get()
    }

    private fun evaluated(
        assessment: UUID, framework: String = "nis2-qnrcs", at: Instant = T0, tenant: TenantId = client,
        coverage: Double? = 0.6, gaps: Int? = 4, engine: String? = "controls-1", controls: Int? = 10,
    ) = AssessmentWasEvaluated(tenant, assessment, framework, 1, at, coverage, gaps, engine, controls)

    private fun validated(assessment: UUID, at: Instant, tenant: TenantId = client) =
        RoadmapWasValidated(tenant, assessment, "sub-marta", at)

    private fun collected(provider: String, outcome: EvidenceOutcome, at: Instant, tenant: TenantId = client) =
        EvidenceWasCollected(tenant, provider, UUID.randomUUID(), setOf("PR.SP-4-S"), outcome, EvidenceStrength.TECHNICALLY_VERIFIED, at)

    private fun asResponsible(tenant: TenantId = client): ResultActionsDsl = mvc.get(SUMMARY) {
        header("Authorization", "Bearer responsible.r-${UUID.randomUUID()}.${tenant.value}")
    }

    @Test
    fun `each framework shows its latest validated evaluation, with the engine's figures, never one under review`() {
        // Arrange: NIS2 validated, then reassessed (not validated yet); SOC-CMM evaluated only.
        val nis2 = UUID.randomUUID()
        val reassessment = UUID.randomUUID()
        deliver(
            client,
            evaluated(nis2, at = T0, coverage = 0.6, gaps = 4),
            validated(nis2, T0.plusSeconds(3600)),
            evaluated(reassessment, at = T0.plusSeconds(7200), coverage = 0.9, gaps = 1),
            evaluated(UUID.randomUUID(), framework = "soc-cmm", at = T0),
        )

        // Act + Assert
        asResponsible().andExpect {
            status { isOk() }
            jsonPath("$.frameworks.length()") { value(1) }
            jsonPath("$.frameworks[0].framework") { value("nis2-qnrcs") }
            jsonPath("$.frameworks[0].assessmentId") { value(nis2.toString()) }
            jsonPath("$.frameworks[0].catalogueVersion") { value(1) }
            jsonPath("$.frameworks[0].coverage") { value(0.6) }
            jsonPath("$.frameworks[0].openGaps") { value(4) }
            jsonPath("$.frameworks[0].evaluatedControls") { value(10) }
            jsonPath("$.frameworks[0].engineVersion") { value("controls-1") }
            jsonPath("$.frameworks[0].validatedAt") { value("2026-11-20T11:00:00Z") }
        }
    }

    @Test
    fun `a provider that withdrew its evidence is not shown until it collects again`() {
        deliver(
            client,
            evaluated(UUID.randomUUID()),
            collected("code-repository", NOT_SATISFIED, T0),
            collected("external-surface", SATISFIED, T0),
            EvidenceWasWithdrawn(client, "code-repository", T0.plusSeconds(60)),
        )

        asResponsible().andExpect {
            jsonPath("$.evidence.length()") { value(1) }
            jsonPath("$.evidence[0].provider") { value("external-surface") }
        }

        deliver(client, collected("code-repository", SATISFIED, T0.plusSeconds(120)))

        asResponsible().andExpect {
            jsonPath("$.evidence.length()") { value(2) }
            jsonPath("$.evidence[0].satisfied") { value(1) }
            jsonPath("$.evidence[0].notSatisfied") { value(0) }
        }
    }

    @Test
    fun `unknown figures are null, never 0, and nothing validated is an empty list`() {
        val old = UUID.randomUUID()
        deliver(client, evaluated(old, coverage = null, gaps = null, engine = null, controls = null), validated(old, T0.plusSeconds(60)))

        asResponsible().andExpect {
            jsonPath("$.frameworks[0].coverage") { value(null as Any?) }
            jsonPath("$.frameworks[0].openGaps") { value(null as Any?) }
            jsonPath("$.frameworks[0].evaluatedControls") { value(null as Any?) }
            jsonPath("$.frameworks[0].engineVersion") { value(null as Any?) }
        }
        asResponsible(other).andExpect {
            status { isOk() }
            jsonPath("$.frameworks.length()") { value(0) }
            jsonPath("$.evidence.length()") { value(0) }
            jsonPath("$.consultant") { value(null as Any?) }
        }
    }

    @Test
    fun `evidence counts each provider's latest run only, ordered by provider`() {
        deliver(
            client,
            collected("code-repository", NOT_SATISFIED, T0),
            collected("code-repository", SATISFIED, T0.plusSeconds(3600)),
            collected("code-repository", NOT_SATISFIED, T0.plusSeconds(3600)),
            collected("code-repository", SATISFIED, T0.plusSeconds(3600)),
            collected("external-surface", NOT_SATISFIED, T0),
        )
        deliver(other, collected("code-repository", SATISFIED, T0.plusSeconds(9000), tenant = other))

        asResponsible().andExpect {
            jsonPath("$.evidence.length()") { value(2) }
            jsonPath("$.evidence[0].provider") { value("code-repository") }
            jsonPath("$.evidence[0].satisfied") { value(2) }
            jsonPath("$.evidence[0].notSatisfied") { value(1) }
            jsonPath("$.evidence[0].lastCollectedAt") { value("2026-11-20T11:00:00Z") }
            jsonPath("$.evidence[1].provider") { value("external-surface") }
            jsonPath("$.evidence[1].satisfied") { value(0) }
            jsonPath("$.evidence[1].notSatisfied") { value(1) }
        }
    }

    @Test
    fun `the consultant currently assigned, with name, work e-mail and emergency phone`() {
        deliver(client, ConsultantWasAssigned(client, "sub-ana", T0))
        identity.emails[client.value] = mapOf("sub-ana" to "ana@consultora.pt")
        identity.phones["sub-ana"] = "+351912345678"
        identity.names["sub-ana"] = "Ana Sousa"

        asResponsible().andExpect {
            jsonPath("$.consultant.name") { value("Ana Sousa") }
            jsonPath("$.consultant.email") { value("ana@consultora.pt") }
            jsonPath("$.consultant.emergencyPhone") { value("+351912345678") }
        }
    }

    @Test
    fun `a consultant without an emergency phone still shows, with the phone null (FR34)`() {
        deliver(client, ConsultantWasAssigned(client, "sub-ana", T0))
        identity.emails[client.value] = mapOf("sub-ana" to "ana@consultora.pt")
        identity.names["sub-ana"] = "Ana Sousa"

        asResponsible().andExpect {
            jsonPath("$.consultant.email") { value("ana@consultora.pt") }
            jsonPath("$.consultant.emergencyPhone") { value(null as Any?) }
        }
    }

    @Test
    fun `a consultant without an e-mail is no contact, even with an emergency phone`() {
        deliver(client, ConsultantWasAssigned(client, "sub-ana", T0))
        identity.withoutEmail[client.value] = setOf("sub-ana")
        identity.phones["sub-ana"] = "+351912345678"
        identity.names["sub-ana"] = "Ana Sousa"

        asResponsible().andExpect {
            status { isOk() }
            jsonPath("$.consultant") { value(null as Any?) }
        }
    }

    @Test
    fun `a reassignment shows at once, and with several the one in ConsultantAssigned, else the lowest sub`() {
        // The read model holds the organization's ConsultantAssigned (sub-ana); the IdP says who holds the client now.
        deliver(client, ConsultantWasAssigned(client, "sub-ana", T0))
        identity.names += mapOf("sub-ana" to "Ana Sousa", "sub-rui" to "Rui Costa", "sub-zé" to "Zé Lima")

        identity.emails[client.value] = mapOf("sub-rui" to "rui@consultora.pt")
        asResponsible().andExpect { jsonPath("$.consultant.name") { value("Rui Costa") } }

        identity.emails[client.value] = mapOf("sub-zé" to "ze@consultora.pt", "sub-ana" to "ana@consultora.pt")
        asResponsible().andExpect { jsonPath("$.consultant.email") { value("ana@consultora.pt") } }

        identity.emails[client.value] = mapOf("sub-zé" to "ze@consultora.pt", "sub-rui" to "rui@consultora.pt")
        asResponsible().andExpect { jsonPath("$.consultant.name") { value("Rui Costa") } }
    }

    @Test
    fun `a consultant the directory answers as removed is no consultant, never the placeholder or the e-mail`() {
        deliver(client, ConsultantWasAssigned(client, "sub-ana", T0))
        identity.emails[client.value] = mapOf("sub-ana" to "ana@consultora.pt")

        asResponsible().andExpect {
            status { isOk() }
            jsonPath("$.consultant") { value(null as Any?) }
        }
    }

    @Test
    fun `a bug while reading the contact propagates (a 500), never a contact read as unavailable`() {
        deliver(client, ConsultantWasAssigned(client, "sub-ana", T0))
        identity.contactsBug = true

        // MockMvc rethrows what no handler maps; in the app it is a 500.
        assertThatThrownBy { asResponsible() }.hasRootCauseInstanceOf(IllegalArgumentException::class.java)
    }

    @Test
    fun `nobody listed by the core is no consultant, never the one in ConsultantAssigned`() {
        // Removed from the organization, disabled, or an account without an e-mail: ConsultantContacts lists nobody.
        deliver(client, ConsultantWasAssigned(client, "sub-ana", T0))
        identity.names["sub-ana"] = "Ana Sousa"

        asResponsible().andExpect {
            status { isOk() }
            jsonPath("$.consultant") { value(null as Any?) }
        }
    }

    @Test
    fun `when the identity provider fails the dashboard still loads, the consultant with no details`() {
        val nis2 = UUID.randomUUID()
        deliver(client, evaluated(nis2), validated(nis2, T0.plusSeconds(60)), ConsultantWasAssigned(client, "sub-ana", T0))
        identity.emails[client.value] = mapOf("sub-ana" to "ana@consultora.pt")
        identity.phones["sub-ana"] = "+351912345678"

        identity.contactsDown = true
        asResponsible().andExpect {
            status { isOk() }
            jsonPath("$.frameworks.length()") { value(1) }
            jsonPath("$.consultant.name") { value(null as Any?) }
            jsonPath("$.consultant.email") { value(null as Any?) }
            jsonPath("$.consultant.emergencyPhone") { value(null as Any?) }
        }

        identity.contactsDown = false
        identity.namesDown = true
        asResponsible().andExpect {
            status { isOk() }
            jsonPath("$.consultant.name") { value(null as Any?) }
            jsonPath("$.consultant.email") { value("ana@consultora.pt") }
            jsonPath("$.consultant.emergencyPhone") { value("+351912345678") }
        }
    }

    @Test
    fun `when the identity provider fails, an organization that never had a consultant still has none`() {
        identity.contactsDown = true
        asResponsible().andExpect {
            status { isOk() }
            jsonPath("$.consultant") { value(null as Any?) }
        }
    }

    @Test
    fun `the consultant reads an assigned client, never another, and the analyst never`() {
        val nis2 = UUID.randomUUID()
        deliver(client, evaluated(nis2), validated(nis2, T0.plusSeconds(60)))

        mvc.get(SUMMARY) {
            header("Authorization", "Bearer consultant.c-${UUID.randomUUID()}.${client.value}")
            header("X-Alinha-Tenant", client.value.toString())
        }.andExpect {
            status { isOk() }
            jsonPath("$.frameworks[0].assessmentId") { value(nis2.toString()) }
        }
        mvc.get(SUMMARY) {
            header("Authorization", "Bearer consultant.c-${UUID.randomUUID()}.${client.value}")
            header("X-Alinha-Tenant", other.value.toString())
        }.andExpect { status { isForbidden() } }
        mvc.get(SUMMARY) {
            header("Authorization", "Bearer analyst.a-${UUID.randomUUID()}.${client.value}")
        }.andExpect { status { isForbidden() } }
    }

    private fun storedEvaluation(catalogueVersion: Int = 1, engine: String = "controls-1") = Evaluation(
        engineVersion = engine, currentLevel = null, targetLevel = "basic", coverage = 0.6,
        controls = listOf(
            ControlEvaluation("CTRL-A", "basic", ControlStatus.COMPLIANT, "CTRL", null),
            ControlEvaluation("CTRL-B", "basic", ControlStatus.GAP, "CTRL", null),
            ControlEvaluation("CTRL-C", "basic", ControlStatus.COMPLIANT, "CTRL", null),
        ),
        framework = "nis2-qnrcs", catalogueVersion = catalogueVersion, domains = emptyList(), gaps = emptyList(),
    )

    /** Validates a NIS2 assessment and returns its id: what the dashboard row shows. */
    private fun validatedNis2(): UUID {
        val id = UUID.randomUUID()
        deliver(client, evaluated(id), validated(id, T0.plusSeconds(60)))
        return id
    }

    @Test
    fun `a framework carries the engine's score per area, an empty area as null and unmapped controls counted`() {
        evaluations.byAssessment[validatedNis2()] = storedEvaluation()

        asResponsible().andExpect {
            status { isOk() }
            jsonPath("$.frameworks[0].areas.mappingVersion") { value(2) }
            jsonPath("$.frameworks[0].areas.engineVersion") { value("controls-1") }
            jsonPath("$.frameworks[0].areas.unmappedControls") { value(1) }
            jsonPath("$.frameworks[0].areas.areas.length()") { value(3) }
            jsonPath("$.frameworks[0].areas.areas[0].area") { value("people") }
            jsonPath("$.frameworks[0].areas.areas[0].coverage") { value(1.0) }
            jsonPath("$.frameworks[0].areas.areas[1].area") { value("technology") }
            jsonPath("$.frameworks[0].areas.areas[1].coverage") { value(0.0) }
            jsonPath("$.frameworks[0].areas.areas[1].evaluatedControls") { value(1) }
            jsonPath("$.frameworks[0].areas.areas[2].area") { value("processes") }
            jsonPath("$.frameworks[0].areas.areas[2].coverage") { value(null as Any?) }
            jsonPath("$.frameworks[0].areas.areas[2].evaluatedControls") { value(0) }
        }
    }

    @Test
    fun `no area score when there is no stored evaluation or it is not the one the dashboard shows`() {
        val id = validatedNis2()

        asResponsible().andExpect { jsonPath("$.frameworks[0].areas") { value(null as Any?) } }

        evaluations.byAssessment[id] = storedEvaluation(catalogueVersion = 2)
        asResponsible().andExpect { jsonPath("$.frameworks[0].areas") { value(null as Any?) } }

        evaluations.byAssessment[id] = storedEvaluation(engine = "controls-0")
        asResponsible().andExpect { jsonPath("$.frameworks[0].areas") { value(null as Any?) } }
    }

    @Test
    fun `a newer evaluation not yet validated never gives the client its area score`() {
        validatedNis2()
        // The framework's latest stored evaluation is a newer one, still in review: not the validated assessment's.
        evaluations.byFramework["nis2-qnrcs"] = storedEvaluation()

        asResponsible().andExpect { jsonPath("$.frameworks[0].areas") { value(null as Any?) } }
    }
}
