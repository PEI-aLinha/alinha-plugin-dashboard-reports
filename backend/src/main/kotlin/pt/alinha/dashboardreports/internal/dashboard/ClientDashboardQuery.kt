package pt.alinha.dashboardreports.internal.dashboard

import org.slf4j.LoggerFactory
import org.springframework.stereotype.Component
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
     * The consultant currently assigned ([ConsultantContacts]: whoever holds the organization now), preferring the
     * one [lastAssigned] by `ConsultantAssigned` when several do. [ConsultantContacts] leaves out an account with no
     * e-mail, so with none listed the latest assignment is shown, with no e-mail. When the identity provider fails,
     * an organization that had a consultant assigned still shows one, with no details.
     */
    private fun consultant(lastAssigned: String?): ClientDashboardConsultant? {
        val emails = try {
            contacts.consultantEmails()
        } catch (e: RuntimeException) {
            log.warn("Consultant contacts unavailable for the dashboard: {}", e.javaClass.simpleName)
            return lastAssigned?.let { ClientDashboardConsultant(name = null, email = null) }
        }
        val sub = when {
            lastAssigned != null && lastAssigned in emails -> lastAssigned
            emails.isNotEmpty() -> emails.keys.min()
            else -> lastAssigned
        } ?: return null
        return ClientDashboardConsultant(name = nameOf(sub), email = emails[sub])
    }

    private fun nameOf(sub: String): String? = try {
        directory.names(listOf(sub))[sub]?.name
    } catch (e: RuntimeException) {
        log.warn("Consultant name unavailable for the dashboard: {}", e.javaClass.simpleName)
        null
    }
}
