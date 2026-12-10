package pt.alinha.dashboardreports.internal.report

import org.apache.pdfbox.Loader
import org.apache.pdfbox.pdmodel.font.PDType1Font
import org.apache.pdfbox.pdmodel.font.Standard14Fonts
import org.apache.pdfbox.text.PDFTextStripper
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import java.time.Instant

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
    fun `a validation whose name could not be read still shows its date`() {
        val unknown = framework(1).copy(validatedBy = null)

        assertThat(textOf(pdf.render(ComplianceReport("Empresa A", at, listOf(unknown)))))
            .contains("Plano de ação validado a")
            .contains("por —")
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
