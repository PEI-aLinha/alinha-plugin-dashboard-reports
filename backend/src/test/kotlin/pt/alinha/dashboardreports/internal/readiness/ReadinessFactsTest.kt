package pt.alinha.dashboardreports.internal.readiness

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import java.time.LocalDate
import java.util.UUID

class ReadinessFactsTest {
    private fun row(framework: String, status: ReadinessStatus, coverage: Double?, gaps: Int?) =
        ReadinessFramework(framework, UUID.randomUUID(), coverage, gaps, 100, status)

    @Test
    fun `each framework is a fact with its state in words, coverage and gaps`() {
        val readiness = AuditReadiness(
            listOf(row("nis2-qnrcs", ReadinessStatus.CLOSE, 0.82, 3)),
            ReadinessSystem(9, 1), ReadinessTeam(3, 2, LocalDate.of(2026, 12, 20)),
            listOf(ReadinessStep(ReadinessStepKind.CLOSE_GAPS, 3)),
        )

        val facts = readinessFacts(readiness)

        assertThat(facts.first().label).isEqualTo("nis2-qnrcs")
        assertThat(facts.first().value).contains("perto de estar pronto").contains("82%").contains("3 lacunas")
    }

    @Test
    fun `the split between what the platform checks and what the team does is stated`() {
        val readiness = AuditReadiness(
            listOf(row("nis2-qnrcs", ReadinessStatus.IN_PROGRESS, 0.4, 12)),
            ReadinessSystem(9, 1), ReadinessTeam(12, 2, LocalDate.of(2026, 12, 20)), emptyList(),
        )

        val facts = readinessFacts(readiness).associate { it.label to it.value }

        assertThat(facts.getValue("Verificações automáticas")).contains("9").contains("1 a falhar")
        assertThat(facts.getValue("Trabalho da equipa")).contains("12 lacunas").contains("2 ações em atraso").contains("2026-12-20")
    }

    @Test
    fun `unknown coverage is said as unknown, not zero`() {
        val readiness = AuditReadiness(
            listOf(row("nis2-qnrcs", ReadinessStatus.UNKNOWN, null, null)), ReadinessSystem(0, 0), ReadinessTeam(0, 0, null), emptyList(),
        )

        assertThat(readinessFacts(readiness).first().value).contains("desconhecida").doesNotContain("0%")
    }

    @Test
    fun `without a validated assessment the only fact says so`() {
        val readiness = AuditReadinessCalculator.of(emptyList(), emptyList(), null)

        assertThat(readinessFacts(readiness).single().value).contains("nenhuma avaliação validada")
    }
}
