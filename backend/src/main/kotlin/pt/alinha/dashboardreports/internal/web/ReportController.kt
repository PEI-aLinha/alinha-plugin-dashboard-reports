package pt.alinha.dashboardreports.internal.web

import org.springframework.http.ContentDisposition
import org.springframework.http.HttpHeaders
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ProblemDetail
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RestController
import org.springframework.web.bind.annotation.RestControllerAdvice
import pt.alinha.core.access.RequiresPermission
import pt.alinha.dashboardreports.internal.report.ComplianceReportService
import pt.alinha.dashboardreports.internal.report.RoadmapNotValidatedException

/**
 * The organization's compliance report as a PDF (dashboard-reports#5, US17): `GET /api/dashboard-reports/export`,
 * on the client's dashboard and on the consultant's overview of one client. Same permission as the dashboard it
 * summarizes, and the tenant always comes from the token (RNF03).
 */
@RestController
class ReportController(private val reports: ComplianceReportService) {

    @RequiresPermission("dashboard", "read")
    @GetMapping("/api/dashboard-reports/export")
    fun export(): ResponseEntity<ByteArray> = ResponseEntity.ok()
        .contentType(MediaType.APPLICATION_PDF)
        .header(
            HttpHeaders.CONTENT_DISPOSITION,
            ContentDisposition.attachment().filename(FILENAME).build().toString(),
        )
        .body(reports.export())

    private companion object {
        /** ASCII, so no client has to guess the encoding of the header; the organization's name is inside the file. */
        const val FILENAME = "relatorio-de-conformidade.pdf"
    }
}

/** RFC 9457 Problem Details with `code` (ADR 0003); `detail` in Portuguese. */
@RestControllerAdvice(basePackageClasses = [ReportController::class])
class ReportProblems {
    @ExceptionHandler
    fun notValidated(e: RoadmapNotValidatedException): ProblemDetail =
        ProblemDetail.forStatusAndDetail(
            HttpStatus.CONFLICT,
            "O relatório só fica disponível depois de a consultoria validar os resultados e o plano de ação.",
        ).apply { setProperty("code", "REPORT_NOT_VALIDATED") }
}
