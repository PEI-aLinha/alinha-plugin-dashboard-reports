package pt.alinha.dashboardreports.internal.traceability

import org.slf4j.LoggerFactory
import org.springframework.beans.factory.ObjectProvider
import org.springframework.stereotype.Component
import pt.alinha.assessment.api.AssessmentApi

/**
 * [RoadmapActions] from the assessment plugin's public API (`AssessmentApi.roadmapActions`), for the current tenant
 * only, as the source does. The actions of a roadmap not yet validated are included: only the consultant sees this view.
 * Works when the assessment plugin is absent (nothing) or fails (a warning, nothing), so the view still renders (ADR 0012).
 */
@Component
class AssessmentRoadmapActions(private val assessment: ObjectProvider<AssessmentApi>) : RoadmapActions {

    override fun byControl(framework: String): Map<String, List<ActionRef>> {
        val api = assessment.ifAvailable ?: return emptyMap()
        return try {
            api.roadmapActions(framework)
                .groupBy({ it.controlId }, { ActionRef(it.id, it.title, it.status, it.dueDate) })
        } catch (e: RuntimeException) {
            log.warn("The roadmap actions of {} could not be read; the traceability view shows none", framework, e)
            emptyMap()
        }
    }

    private companion object {
        private val log = LoggerFactory.getLogger(AssessmentRoadmapActions::class.java)
    }
}
