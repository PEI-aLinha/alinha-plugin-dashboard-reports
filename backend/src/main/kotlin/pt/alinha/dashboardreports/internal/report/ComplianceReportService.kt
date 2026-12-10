package pt.alinha.dashboardreports.internal.report

import org.springframework.stereotype.Component
import org.springframework.transaction.support.TransactionTemplate
import pt.alinha.core.audit.AuditTrail
import pt.alinha.core.tenant.TenantContext

/**
 * The organization's compliance report as a PDF (dashboard-reports#5, US17): the current tenant's validated results
 * only, and an audit entry for every export (RNF04). A write, in the sense the audit trail cares about: the board and
 * the auditors get a copy of the organization's data, so who took it and when has to be on record.
 *
 * The entry is written before the file is handed over: an export whose audit fails is not downloaded, and every copy
 * has its entry. Its own short transaction, so the identity provider's answer (names) and the PDF's rendering never
 * hold a database connection.
 */
@Component
class ComplianceReportService(
    private val query: ComplianceReportQuery,
    private val pdf: ComplianceReportPdf,
    private val audit: AuditTrail,
    private val tenants: TenantContext,
    private val transactions: TransactionTemplate,
) {
    fun export(): ByteArray {
        val report = query.report()
        val file = pdf.render(report)
        transactions.executeWithoutResult {
            audit.record(
                ACTION, ENTITY_TYPE, tenants.current().value.toString(),
                mapOf("frameworks" to report.frameworks.map { it.framework }),
            )
        }
        return file
    }

    private companion object {
        const val ACTION = "report.export"
        const val ENTITY_TYPE = "report"
    }
}
