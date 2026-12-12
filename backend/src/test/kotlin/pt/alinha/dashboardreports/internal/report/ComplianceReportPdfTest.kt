package pt.alinha.dashboardreports.internal.report

import org.apache.pdfbox.Loader
import org.apache.pdfbox.pdmodel.font.PDType1Font
import org.apache.pdfbox.pdmodel.font.Standard14Fonts
import org.apache.pdfbox.text.PDFTextStripper
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import pt.alinha.dashboardreports.internal.history.ScoreTrend
import pt.alinha.riskassets.api.RiskLevel
import java.time.Instant
import java.time.LocalDate

/** The PDF's layout on its own (dashboard-reports#5): wrapping, page breaks and the "—" of an unknown figure. */
class ComplianceReportPdfTest {
    private val pdf = ComplianceReportPdf()
    private val at: Instant = Instant.parse("2026-11-20T10:00:00Z")

    private fun framework(n: Int, coverage: Double? = 0.5, gaps: Int? = 3) = ReportedFramework(
        framework = "framework-$n",
        title = "Referencial $n com um título suficientemente longo para obrigar a quebrar a linha na página",
        catalogueVersion = n,
        evaluatedAt = at,
        validatedAt = at,
        validatedBy = "Ana Sousa",
        coverage = coverage,
        openGaps = gaps,
    )

    @Test
    fun `a long report wraps and starts new pages, and every framework is still readable`() {
        val report = ComplianceReport("Empresa A", at, (1..40).map(::framework))

        val bytes = pdf.render(report)

        Loader.loadPDF(bytes).use { document ->
            assertThat(document.numberOfPages).isGreaterThan(1)
            val text = PDFTextStripper().getText(document)
            assertThat(text).contains("Empresa A").contains("Referencial 1 ").contains("Referencial 40 ")
        }
    }

    @Test
    fun `a figure the read models do not know is a dash, never a zero`() {
        val bytes = pdf.render(ComplianceReport("Empresa A", at, listOf(framework(1, coverage = null, gaps = null))))

        assertThat(textOf(bytes)).contains("cobertura de —").contains("medidas por cumprir: —")
    }

    @Test
    fun `the report says the document is automatic and who validated it, with the date`() {
        val text = textOf(pdf.render(ComplianceReport("Empresa A", at, listOf(framework(1)))))

        assertThat(text).contains("Documento gerado automaticamente, validado por Ana Sousa em 20/11/2026.")
    }

    @Test
    fun `the trend is worded with its direction and span, and a missing one is said, never zero`() {
        val up = framework(1).copy(trend = ScoreTrend(6, 30))
        val down = framework(2).copy(trend = ScoreTrend(-1, 14))
        val none = framework(3)

        val text = textOf(pdf.render(ComplianceReport("Empresa A", at, listOf(up, down, none))))

        assertThat(text).contains("subiu 6 pontos em 30 dias").contains("desceu 1 ponto em 14 dias")
            .contains("ainda não há histórico suficiente")
    }

    @Test
    fun `each control shows its status and the source and date of its evidence`() {
        val controls = listOf(
            ReportedControl("PR.AC-1", "Controlo de acessos", "gap", listOf(ReportedEvidence("code-repository", at, false))),
            ReportedControl("PR.DS-2", "Cifra", "compliant", emptyList()),
        )

        val text = textOf(pdf.render(ComplianceReport("Empresa A", at, listOf(framework(1).copy(controls = controls)))))

        assertThat(text).contains("Por cumprir").contains("PR.AC-1")
            .contains("code-repository, 20/11/2026, falha")
            .contains("Cumprida").contains("nenhuma recolhida automaticamente")
    }

    @Test
    fun `controls of a newer evaluation under review are held back with a note`() {
        val held = framework(1).copy(controlsHeldBack = true)

        assertThat(textOf(pdf.render(ComplianceReport("Empresa A", at, listOf(held)))))
            .contains("reavaliação à espera de validação")
    }

    @Test
    fun `risks and the action plan are listed with owner, due date and status`() {
        val report = ComplianceReport(
            "Empresa A", at, listOf(framework(1)), riskCount = 4,
            risks = listOf(ReportedRisk("Perda de dados", RiskLevel.HIGH)),
            actionPlan = listOf(
                ReportedPlanAction("Ativar cópias de segurança", false, "Rui Costa", LocalDate.parse("2026-12-31")),
                ReportedPlanAction("Rever acessos", true, null, null),
            ),
        )

        val text = textOf(pdf.render(report))

        assertThat(text).contains("Riscos registados: 4.").contains("Perda de dados (nível alto)")
            .contains("Ativar cópias de segurança").contains("responsável: Rui Costa").contains("prazo: 31/12/2026")
            .contains("concluída").contains("responsável: —")
    }

    @Test
    fun `an empty plan is said, not left blank`() {
        assertThat(textOf(pdf.render(ComplianceReport("Empresa A", at, listOf(framework(1))))))
            .contains("Nenhuma ação atribuída")
    }

    @Test
    fun `a validation whose name could not be read still shows its date`() {
        val unknown = framework(1).copy(validatedBy = null)

        assertThat(textOf(pdf.render(ComplianceReport("Empresa A", at, listOf(unknown)))))
            .contains("validado por —")
    }

    @Test
    fun `characters the font cannot draw never break the export`() {
        val foreign = framework(1).copy(validatedBy = "Şerban Popescu")
        val report = ComplianceReport("Łódź\nLda", at, listOf(foreign))

        val text = textOf(pdf.render(report))

        // WinAnsi has "ó" but not "Ł", "ź" or "Ş"; a newline becomes a space instead of a 500 (dashboard-reports#5).
        assertThat(text).contains("?ód? Lda").contains("?erban Popescu")
    }

    @Test
    fun `a single word wider than the page is broken, not drawn past the margin`() {
        val name = "Componentes".repeat(40)

        val text = textOf(pdf.render(ComplianceReport(name, at, listOf(framework(1)))))

        val helvetica = PDType1Font(Standard14Fonts.FontName.HELVETICA)
        val widest = text.lines().maxOf { helvetica.getStringWidth(it) / 1000 * 9 }
        assertThat(widest).isLessThanOrEqualTo(483.5f)
        // Broken into pieces, so the whole name is no longer on one line.
        assertThat(text.lines().none { it == name }).isTrue()
    }

    private fun textOf(bytes: ByteArray): String = Loader.loadPDF(bytes).use { PDFTextStripper().getText(it) }
}
