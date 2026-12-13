package pt.alinha.dashboardreports.internal.traceability

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.support.StaticListableBeanFactory
import pt.alinha.core.compliance.ControlEvaluation
import pt.alinha.core.compliance.ControlStatus
import pt.alinha.core.compliance.Evaluation
import pt.alinha.core.compliance.EvaluationResults
import pt.alinha.core.compliance.GapReason

class EngineControlResultsTest {
    private val evaluation = Evaluation(
        engineVersion = "controls-2026.12-v2", currentLevel = null, targetLevel = "essential", coverage = 0.5,
        controls = listOf(
            ControlEvaluation("GR.CO-1-B", "basic", ControlStatus.COMPLIANT, "GR", null),
            ControlEvaluation("PR.AC-1-B", "basic", ControlStatus.PARTIAL, "PR", GapReason.ANSWERED_PARTIAL),
            ControlEvaluation("PR.AC-2-B", "basic", ControlStatus.GAP, "PR", GapReason.ANSWERED_NO),
        ),
        framework = "nis2-qnrcs", catalogueVersion = 3, domains = emptyList(), gaps = emptyList(),
    )

    private fun results(source: EvaluationResults?) = EngineControlResults(
        StaticListableBeanFactory().apply { source?.let { addBean("evaluationResults", it) } }
            .getBeanProvider(EvaluationResults::class.java),
    )

    @Test
    fun `gives the engine's latest evaluation as the traceability view reads it`() {
        // Arrange
        val source = object : EvaluationResults {
            override fun latest(framework: String) = evaluation.takeIf { framework == "nis2-qnrcs" }
            override fun of(framework: String, assessmentId: java.util.UUID): Evaluation? = null
        }

        // Act
        val latest = results(source).latest("nis2-qnrcs")

        // Assert
        assertThat(latest).isEqualTo(
            EvaluatedControls(
                catalogueVersion = 3,
                engineVersion = "controls-2026.12-v2",
                controls = mapOf(
                    "GR.CO-1-B" to ControlOutcome("compliant", null),
                    "PR.AC-1-B" to ControlOutcome("partial", "answered-partial"),
                    "PR.AC-2-B" to ControlOutcome("gap", "answered-no"),
                ),
            ),
        )
    }

    @Test
    fun `the answer gap reasons have the contract's lower-case ids (alinha#267)`() {
        assertThat(listOf(GapReason.ANSWERED_NO, GapReason.ANSWERED_UNKNOWN, GapReason.ANSWERED_PARTIAL).map(::reasonId))
            .containsExactly("answered-no", "answered-unknown", "answered-partial")
    }

    @Test
    fun `every gap reason the core adds gets a lower-case hyphenated id`() {
        assertThat(GapReason.entries.map(::reasonId)).allSatisfy { id ->
            assertThat(id).matches("[a-z]+(-[a-z]+)*")
        }
    }

    @Test
    fun `nothing for a framework without an evaluation`() {
        val none = object : EvaluationResults {
            override fun latest(framework: String): Evaluation? = null
            override fun of(framework: String, assessmentId: java.util.UUID): Evaluation? = null
        }

        assertThat(results(none).latest("soc-cmm")).isNull()
    }

    @Test
    fun `nothing when no plugin stores evaluations`() {
        assertThat(results(null).latest("nis2-qnrcs")).isNull()
    }
}
