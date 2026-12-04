package pt.alinha.dashboardreports.internal.traceability

import org.springframework.beans.factory.ObjectProvider
import org.springframework.stereotype.Component
import pt.alinha.core.compliance.EvaluationResults
import pt.alinha.core.compliance.GapReason

/**
 * [ControlResults] from the core's `EvaluationResults`, which the assessment plugin implements over the evaluations it
 * stores (assessment#27, #44). So the traceability view shows the Compliance Engine's statuses as they are (RNF05):
 * `compliant`, `partial` or `gap`, and the gap reason's contract id (`answered-no`, alinha#267). Reads the current tenant only, as the source does.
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
                control.controlId to ControlOutcome(control.status.name.lowercase(), control.reason?.let(::reasonId))
            },
        )
    }
}

/**
 * A gap reason as `ControlTrace.reason` names it in the contract: lower case with hyphens (`ANSWERED_NO` ->
 * `answered-no`), like the engine's JSON since alinha#267. Never the Kotlin constant's name.
 */
internal fun reasonId(reason: GapReason): String = reason.name.lowercase().replace('_', '-')
