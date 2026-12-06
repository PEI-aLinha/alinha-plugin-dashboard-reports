package pt.alinha.dashboardreports.internal.dashboard

import org.slf4j.LoggerFactory
import org.springframework.stereotype.Component
import org.springframework.web.ErrorResponseException
import org.springframework.web.client.RestClientException
import pt.alinha.core.identity.DisplayNameKind
import pt.alinha.core.identity.UserDirectory
import pt.alinha.core.tenant.ConsultantContacts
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
)

data class ClientDashboardEvidence(
    val provider: String,
    val satisfied: Long,
    val notSatisfied: Long,
    val lastCollectedAt: Instant,
)

/** Both null when the identity provider did not answer: "assigned, details unavailable", never "nobody". */
data class ClientDashboardConsultant(val name: String?, val email: String?)

/**
 * The current organization's compliance dashboard (#4, FR27, US25). Frameworks and evidence come from the read
 * models (#2), as the Compliance Engine and the providers produced them: nothing is computed here (NFR05). The
 * consultant is read from the core on every call and never stored: their e-mail and name are personal data.
 */
@Component
class ClientDashboardQuery(
    private val assessments: AssessmentSummaryRepository,
    private val evidence: EvidenceEntryRepository,
    private val assignments: ConsultantAssignmentRepository,
    private val contacts: ConsultantContacts,
    private val directory: UserDirectory,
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
                it.validatedAt!!,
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
     * named person; one that never had one gets null. When only the name cannot be read, the e-mail still shows.
     * Only an identity provider failure is caught ([isIdentityFailure]): any other exception is a bug and answers 500.
     */
    private fun consultant(firstAssigned: String?): ClientDashboardConsultant? {
        val emails = try {
            contacts.consultantEmails()
        } catch (e: RuntimeException) {
            if (!e.isIdentityFailure()) throw e
            log.warn("Consultant contacts unavailable for the dashboard: {}", e.javaClass.simpleName)
            return firstAssigned?.let { ClientDashboardConsultant(name = null, email = null) }
        }
        if (emails.isEmpty()) return null
        val sub = firstAssigned?.takeIf { it in emails } ?: emails.keys.min()
        val name = try {
            directory.names(listOf(sub))[sub]
        } catch (e: RuntimeException) {
            if (!e.isIdentityFailure()) throw e
            log.warn("Consultant name unavailable for the dashboard: {}", e.javaClass.simpleName)
            return ClientDashboardConsultant(name = null, email = emails[sub])
        }
        if (name?.kind == DisplayNameKind.REMOVED) return null
        return ClientDashboardConsultant(name = name?.name, email = emails[sub])
    }

    /**
     * The identity provider did not answer: its HTTP client failed ([RestClientException]), its time budget ran out or
     * it is misconfigured ([IllegalStateException]), or the core already turned it into a 503 ([ErrorResponseException]).
     */
    private fun RuntimeException.isIdentityFailure() =
        this is RestClientException || this is ErrorResponseException || this is IllegalStateException
}
