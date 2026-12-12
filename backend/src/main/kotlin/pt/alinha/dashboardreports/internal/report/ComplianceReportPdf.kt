package pt.alinha.dashboardreports.internal.report

import org.apache.pdfbox.pdmodel.PDDocument
import org.apache.pdfbox.pdmodel.PDPage
import org.apache.pdfbox.pdmodel.PDPageContentStream
import org.apache.pdfbox.pdmodel.common.PDRectangle
import org.apache.pdfbox.pdmodel.font.PDType1Font
import org.apache.pdfbox.pdmodel.font.Standard14Fonts
import org.springframework.stereotype.Component
import pt.alinha.dashboardreports.internal.history.ScoreTrend
import pt.alinha.riskassets.api.RiskLevel
import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlin.math.abs
import kotlin.math.floor

/**
 * Renders the organization's compliance report as an A4 PDF (dashboard-reports#5, US17), for the board and auditors:
 * the aLinha identity, the organization, and each validated framework with its catalogue version, dates, who validated
 * it and the Compliance Engine's figures. Text only, with the standard Helvetica fonts, so the file needs no embedded
 * font and opens anywhere; the figures are the read model's, never recomputed here (NFR05).
 */
@Component
class ComplianceReportPdf {

    fun render(report: ComplianceReport): ByteArray = PDDocument().use { document ->
        Text(document).use { text ->
            text.paragraph("aLinha · Cibersegurança e conformidade", text.regular, 9f, grey = true)
            text.space(6f)
            text.paragraph("Relatório de conformidade", text.bold, 20f)
            text.paragraph(report.organization, text.bold, 14f)
            text.paragraph(
                "Resultados validados pela consultoria aLinha. Gerado a ${date(report.generatedAt)}.",
                text.regular, 10f, grey = true,
            )
            report.frameworks.forEach { frameworkSection(text, it) }
            risks(text, report)
            plan(text, report)
        }
        val out = ByteArrayOutputStream()
        document.save(out)
        out.toByteArray()
    }

    private fun frameworkSection(text: Text, framework: ReportedFramework) {
        text.space(18f)
        text.paragraph(framework.title, text.bold, 13f)
        text.paragraph("Versão ${framework.catalogueVersion} do catálogo", text.regular, 10f, grey = true)
        text.space(3f)
        text.paragraph(
            "Avaliação de ${date(framework.evaluatedAt)} · cobertura de ${coverage(framework.coverage)} · " +
                "medidas por cumprir: ${framework.openGaps ?: UNKNOWN}",
            text.regular, 11f,
        )
        text.paragraph(trend(framework.trend), text.regular, 11f)
        text.paragraph(
            "Documento gerado automaticamente, validado por ${framework.validatedBy ?: UNKNOWN} em ${date(framework.validatedAt)}.",
            text.regular, 11f,
        )
        controls(text, framework)
    }

    /** "subiu 6 pontos em 30 dias"; no trend is said as such, never as "0 pontos". */
    private fun trend(trend: ScoreTrend?): String {
        if (trend == null) return "Evolução: ainda não há histórico suficiente para mostrar."
        val points = abs(trend.deltaPoints)
        val unit = if (points == 1) "ponto" else "pontos"
        val change = when {
            trend.deltaPoints > 0 -> "subiu $points $unit"
            trend.deltaPoints < 0 -> "desceu $points $unit"
            else -> "manteve-se"
        }
        return "Evolução: $change em ${trend.days} dias."
    }

    private fun controls(text: Text, framework: ReportedFramework) {
        text.space(6f)
        text.paragraph("Medidas avaliadas e provas", text.bold, 11f)
        if (framework.controlsHeldBack) {
            text.paragraph("Há uma reavaliação à espera de validação: as medidas aparecem depois dela.", text.regular, 10f, grey = true)
            return
        }
        if (framework.controls.isEmpty()) {
            text.paragraph("Sem medidas avaliadas.", text.regular, 10f, grey = true)
            return
        }
        framework.controls.forEach { control ->
            text.paragraph("${STATUS[control.status.lowercase()] ?: control.status} · ${control.id} · ${control.title}", text.regular, 10f)
            val proof = control.evidence.joinToString("; ") {
                "${it.provider}, ${date(it.collectedAt)}, ${if (it.satisfied) "cumpre" else "falha"}"
            }
            text.paragraph("Prova: ${proof.ifEmpty { "nenhuma recolhida automaticamente" }}", text.regular, 9f, grey = true)
        }
    }

    private fun risks(text: Text, report: ComplianceReport) {
        text.space(18f)
        text.paragraph("Riscos", text.bold, 13f)
        text.paragraph("Riscos registados: ${report.riskCount ?: UNKNOWN}.", text.regular, 11f)
        report.risks.forEach { text.paragraph("- ${it.title} (nível ${LEVEL.getValue(it.level)})", text.regular, 10f) }
    }

    private fun plan(text: Text, report: ComplianceReport) {
        text.space(18f)
        text.paragraph("Plano de ação", text.bold, 13f)
        if (report.actionPlan.isEmpty()) {
            text.paragraph("Nenhuma ação atribuída a um responsável.", text.regular, 10f, grey = true)
            return
        }
        report.actionPlan.forEach {
            text.paragraph(
                "- ${it.title} · ${if (it.done) "concluída" else "por fazer"} · responsável: ${it.ownerName ?: UNKNOWN}" +
                    " · prazo: ${it.dueDate?.let(DAY::format) ?: UNKNOWN}",
                text.regular, 10f,
            )
        }
    }

    /** `0.666…` → `66%` (rounded down, so never more than the engine computed); unknown → "—". */
    private fun coverage(coverage: Double?): String =
        coverage?.let { "${floor(it * 100 + 1e-9).toInt()}%" } ?: UNKNOWN

    private fun date(at: Instant): String = DATE.format(at)

    /**
     * A cursor over A4 pages: a paragraph is wrapped to the text width, and a new page starts when the current one runs
     * out of room, so a long report never draws below the margin.
     */
    private class Text(private val document: PDDocument) : Closeable {
        val regular = PDType1Font(Standard14Fonts.FontName.HELVETICA)
        val bold = PDType1Font(Standard14Fonts.FontName.HELVETICA_BOLD)
        private var page = newPage()
        private var out = PDPageContentStream(document, page)
        private var y = TOP

        fun paragraph(value: String, font: PDType1Font, size: Float, grey: Boolean = false) {
            for (line in wrap(drawable(value, font), font, size)) line(line, font, size, grey)
        }

        /**
         * What the standard-14 fonts can draw: WinAnsi only, and `showText` throws for anything else. The organization's
         * name, the catalogue's title and the validator's name all come from outside, so one foreign letter or a pasted
         * line break would turn the export of that tenant into a 500 (dashboard-reports#5). An undrawable character
         * becomes "?" and a control one a space; the account it replaces is still there in the platform's own data.
         */
        private fun drawable(value: String, font: PDType1Font): String = value.map { c ->
            when {
                c.isISOControl() -> ' '
                runCatching { font.encode(c.toString()) }.isSuccess -> c
                else -> '?'
            }
        }.joinToString("")

        fun space(height: Float) {
            y -= height
        }

        override fun close() = out.close()

        private fun line(value: String, font: PDType1Font, size: Float, grey: Boolean) {
            if (y < BOTTOM + size) {
                out.close()
                page = newPage()
                out = PDPageContentStream(document, page)
                y = TOP
            }
            out.beginText()
            out.setFont(font, size)
            val tone = if (grey) GREY else BLACK
            out.setNonStrokingColor(tone, tone, tone)
            out.newLineAtOffset(LEFT, y)
            out.showText(value)
            out.endText()
            y -= size * 1.4f
        }

        private fun newPage() = PDPage(PDRectangle.A4).also(document::addPage)

        /** [value] in the lines that fit [WIDTH]. A word wider than the page is broken, never drawn past the margin. */
        private fun wrap(value: String, font: PDType1Font, size: Float): List<String> {
            val lines = mutableListOf<String>()
            val line = StringBuilder()
            for (word in value.split(' ').filter { it.isNotEmpty() }.flatMap { pieces(it, font, size) }) {
                val candidate = if (line.isEmpty()) word else "$line $word"
                if (line.isNotEmpty() && !fits(candidate, font, size)) {
                    lines += line.toString()
                    line.clear()
                }
                if (line.isNotEmpty()) line.append(' ')
                line.append(word)
            }
            lines += line.toString()
            return lines
        }

        /** One word, in the pieces of it that fit [WIDTH]: an organization name with no spaces still stays on the page. */
        private fun pieces(word: String, font: PDType1Font, size: Float): List<String> {
            if (fits(word, font, size)) return listOf(word)
            val out = mutableListOf<String>()
            var rest = word
            while (rest.isNotEmpty()) {
                var cut = rest.length
                while (cut > 1 && !fits(rest.take(cut), font, size)) cut--
                out += rest.take(cut)
                rest = rest.drop(cut)
            }
            return out
        }

        private fun fits(value: String, font: PDType1Font, size: Float): Boolean =
            font.getStringWidth(value) / 1000 * size <= WIDTH
    }

    private companion object {
        /** A figure the read models cannot know yet: "—", never 0 (as the dashboard shows it). */
        const val UNKNOWN = "—"
        const val LEFT = 56f
        const val WIDTH = 483f
        const val TOP = 800f
        const val BOTTOM = 56f
        const val BLACK = 0f
        const val GREY = 0.35f
        val STATUS = mapOf("compliant" to "Cumprida", "partial" to "Parcial", "gap" to "Por cumprir")
        val LEVEL = mapOf(RiskLevel.HIGH to "alto", RiskLevel.MEDIUM to "médio", RiskLevel.LOW to "baixo")
        val DAY: DateTimeFormatter = DateTimeFormatter.ofPattern("dd/MM/yyyy")
        val DATE: DateTimeFormatter = DateTimeFormatter.ofPattern("dd/MM/yyyy").withZone(ZoneId.of("Europe/Lisbon"))
    }
}
