package pt.alinha.dashboardreports.internal.traceability

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.support.StaticListableBeanFactory
import pt.alinha.assessment.api.AssessmentApi
import pt.alinha.assessment.api.RoadmapActionSummary
import pt.alinha.assessment.api.RoadmapDeadlines
import java.time.LocalDate
import java.util.UUID

class AssessmentRoadmapActionsTest {
    private val a1 = RoadmapActionSummary(UUID.randomUUID(), "CTRL-A", "Ativar MFA", "todo", null)
    private val a2 = RoadmapActionSummary(UUID.randomUUID(), "CTRL-C", "Testar cópias", "in-progress", LocalDate.of(2027, 1, 31))
    private val a3 = RoadmapActionSummary(UUID.randomUUID(), "CTRL-A", "Rever contas", "done", null)

    private fun actions(source: AssessmentApi?) = AssessmentRoadmapActions(
        StaticListableBeanFactory().apply { source?.let { addBean("assessmentApi", it) } }
            .getBeanProvider(AssessmentApi::class.java),
    )

    private fun api(read: (String) -> List<RoadmapActionSummary>) = object : AssessmentApi {
        override fun roadmapDeadlines() = RoadmapDeadlines.NONE
        override fun roadmapActions(framework: String) = read(framework)
    }

    private fun ref(a: RoadmapActionSummary) = ActionRef(a.id, a.title, a.status, a.dueDate)

    @Test
    fun `groups the assessment's actions by control, as the traceability view reads them`() {
        val source = api { if (it == "nis2-qnrcs") listOf(a1, a2, a3) else emptyList() }

        val byControl = actions(source).byControl("nis2-qnrcs")

        assertThat(byControl).isEqualTo(
            mapOf("CTRL-A" to listOf(ref(a1), ref(a3)), "CTRL-C" to listOf(ref(a2))),
        )
    }

    @Test
    fun `nothing when no plugin owns the roadmap`() {
        assertThat(actions(null).byControl("nis2-qnrcs")).isEqualTo(emptyMap<String, List<ActionRef>>())
    }

    @Test
    fun `nothing, not an error, when the assessment plugin fails`() {
        val failing = api { throw IllegalStateException("the roadmap could not be read") }

        assertThat(actions(failing).byControl("nis2-qnrcs")).isEqualTo(emptyMap<String, List<ActionRef>>())
    }
}
