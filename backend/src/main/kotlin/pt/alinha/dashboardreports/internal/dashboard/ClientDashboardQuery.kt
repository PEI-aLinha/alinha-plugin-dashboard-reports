package pt.alinha.dashboardreports.internal.dashboard

import org.slf4j.LoggerFactory
import org.springframework.stereotype.Component
import pt.alinha.core.identity.DisplayNameKind
import pt.alinha.core.identity.UserDirectory
import pt.alinha.core.tenant.ConsultantContacts
import pt.alinha.dashboardreports.internal.isIdentityFailure
import pt.alinha.dashboardreports.internal.readmodel.AssessmentSummaryRepository
import pt.alinha.dashboardreports.internal.readmodel.ConsultantAssignmentRepository
import pt.alinha.dashboardreports.internal.readmodel.EvidenceEntryRepository
import java.time.Instant
import java.util.UUID

/** `ClientDashboard` in the contract (`getDashboardSummary`). */
data class ClientDashboard(
    val frameworks: List<ClientDashboardFramework>,
    val evidence: List<ClientDashboardEvidence>,
    val consultant: ClientDashboardConsultant?,
)

/** Unknown figures are null, never 0: the only encoding of "unknown" in this payload. */
data class ClientDashboardFramework(
    val framework: String,
    val catalogueVersion: Int,
    val assessmentId: UUID,
    val engineVersion: String?,
    val coverage: Double?,
    val openGaps: Int?,
    val validatedAt: Instant,
    /** The controls the engine evaluated, the denominator of [coverage]; null when not known. */
    val evaluatedControls: Int? = null,
    /** The engine's score per area; null when it cannot be given for this evaluation (see [AreaScoresSource]). */
    val areas: ClientDashboardAreas? = null,
)

data class ClientDashboardEvidence(
    val provider: String,
    val satisfied: Long,
    val notSatisfied: Long,
    val lastCollectedAt: Instant,
)

/**
 * All null when the identity provider did not answer: "assigned, details unavailable", never "nobody".
 * [emergencyPhone] is also null when the account has none (FR34).
 */
data class ClientDashboardConsultant(val name: String?, val email: String?, val emergencyPhone: String?) {
    override fun toString(): String =
        "ClientDashboardConsultant(name=${name?.let { "***" }}, email=${email?.let { "***" }}, " +
            "emergencyPhone=${emergencyPhone?.let { "***" }})"
}

/**
 * The current organization's compliance dashboard (#4, FR27, US25). Frameworks and evidence come from the read
 * models (#2), as the Compliance Engine and the providers produced them: nothing is computed here (NFR05). The
 * consultant is read from the core on every call and never stored: their name, e-mail and emergency phone are personal
 * data.
 */
@Component
class ClientDashboardQuery(
    private val assessments: AssessmentSummaryRepository,
    private val evidence: EvidenceEntryRepository,
    private val assignments: ConsultantAssignmentRepository,
    private val contacts: ConsultantContacts,
    private val directory: UserDirectory,
    private val areaScores: AreaScoresSource,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    /**
     * No transaction around it: each read is its own short query, and the identity provider (which can take seconds)
     * never holds a database connection.
     */
    fun dashboard(): ClientDashboard = ClientDashboard(
        frameworks = assessments.latestValidatedPerFramework().map {
            ClientDashboardFramework(
                it.framework!!, it.catalogueVersion!!, it.assessmentId, it.engineVersion, it.coverage, it.openGaps,
                it.validatedAt!!, it.evaluatedControls,
                areaScores.of(it.framework!!, it.assessmentId, it.catalogueVersion!!, it.engineVersion),
            )
        },
        evidence = evidence.latestRunPerProvider().map {
            ClientDashboardEvidence(it.provider, it.satisfied, it.notSatisfied, it.collectedAt)
        },
        consultant = consultant(assignments.findFirstBy()?.consultantId),
    )

    /**
     * The consultant currently assigned ([ConsultantContacts]: whoever holds the organization now). With several, the
     * one in the organization's `ConsultantAssigned` ([firstAssigned]) if still among them, otherwise the lowest
     * `sub`: `ConsultantAssigned` is only ever the first assignment, so it is never read as the current one. Null when
     * [ConsultantContacts] lists nobody, whether nobody holds the organization or the account was disabled or has no
     * e-mail, and null when the directory answers that the account is gone ([DisplayNameKind.REMOVED], between the two
     * reads): a former consultant is never shown as the client's urgent contact.
     *
     * When the identity provider fails, who is assigned now is unknown. An organization that once had a consultant
     * ([firstAssigned]) gets the object with no details, which the page words as "contact unavailable", never as a
     * named person; one that never had one gets null. When only the name cannot be read, the e-mail and phone still
     * show. The emergency phone (FR34) is null when the account has none.
     * Only an identity provider failure is caught ([isIdentityFailure]): any other exception is a bug and answers 500.
     */
    private fun consultant(firstAssigned: String?): ClientDashboardConsultant? {
        // Only consultants with an e-mail, as before FR34: one without is not a contact the client can write to.
        val reachable = try {
            contacts.consultants().filter { it.email != null }.associateBy { it.subject }
        } catch (e: RuntimeException) {
            if (!e.isIdentityFailure()) throw e
            log.warn("Consultant contacts unavailable for the dashboard: {}", e.javaClass.simpleName)
            return firstAssigned?.let { ClientDashboardConsultant(name = null, email = null, emergencyPhone = null) }
        }
        if (reachable.isEmpty()) return null
        val contact = reachable.getValue(firstAssigned?.takeIf { it in reachable } ?: reachable.keys.min())
        val name = try {
            directory.names(listOf(contact.subject))[contact.subject]
        } catch (e: RuntimeException) {
            if (!e.isIdentityFailure()) throw e
            log.warn("Consultant name unavailable for the dashboard: {}", e.javaClass.simpleName)
            return ClientDashboardConsultant(name = null, email = contact.email, emergencyPhone = contact.emergencyPhone)
        }
        if (name?.kind == DisplayNameKind.REMOVED) return null
        return ClientDashboardConsultant(name = name?.name, email = contact.email, emergencyPhone = contact.emergencyPhone)
    }
}
