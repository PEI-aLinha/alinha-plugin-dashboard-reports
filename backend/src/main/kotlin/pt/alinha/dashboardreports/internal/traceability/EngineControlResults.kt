package pt.alinha.dashboardreports.internal.traceability

import org.springframework.beans.factory.ObjectProvider
import org.springframework.stereotype.Component
import pt.alinha.core.compliance.EvaluationResults

/**
 * [ControlResults] from the core's `EvaluationResults`, which the assessment plugin implements over the evaluations it
 * stores (assessment#27, #44). So the traceability view shows the Compliance Engine's statuses as they are (RNF05):
 * `compliant`, `partial` or `gap`, and the gap reason's name. Reads the current tenant only, as the source does.
 * Without a source in the application, nothing is evaluated yet.
 */
@Component
class EngineControlResults(private val evaluations: ObjectProvider<EvaluationResults>) : ControlResults {

    override fun latest(framework: String): EvaluatedControls? {
        val evaluation = evaluations.ifAvailable?.latest(framework) ?: return null
        return EvaluatedControls(
            catalogueVersion = evaluation.catalogueVersion,
            engineVersion = evaluation.engineVersion,
            controls = evaluation.controls.associate { control ->
                control.controlId to ControlOutcome(control.status.name.lowercase(), control.reason?.name)
            },
        )
    }
}
