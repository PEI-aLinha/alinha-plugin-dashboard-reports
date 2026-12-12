package pt.alinha.dashboardreports.internal.dashboard

import org.springframework.beans.factory.ObjectProvider
import org.springframework.stereotype.Component
import pt.alinha.core.compliance.AreaScoring
import pt.alinha.core.compliance.AreaScores
import pt.alinha.core.compliance.EvaluationResults
import java.util.UUID

/** `ClientDashboardAreas` in the contract: the Compliance Engine's score per area (people, technology, processes). */
data class ClientDashboardAreas(
    val mappingVersion: Int,
    val engineVersion: String,
    /** Evaluated controls the area map does not list: in no area, only in the overall coverage. */
    val unmappedControls: Int,
    /** Always three, in the order people, technology, processes. */
    val areas: List<ClientDashboardArea>,
)

/** [area] is `people`, `technology` or `processes`; [coverage] is null, never 0, when no control of it was evaluated. */
data class ClientDashboardArea(
    val area: String,
    val coverage: Double?,
    val evaluatedControls: Int,
    val compliantControls: Int,
)

/**
 * The per-area score of a framework, from the Compliance Engine ([AreaScoring]) over the latest evaluation the
 * assessment plugin stores for the validated assessment ([EvaluationResults.of]). Nothing is computed here (RNF05).
 * Absent (null) when there is no source or no evaluation, when the catalogue version has no area map, or when the stored evaluation is not the one
 * the dashboard shows (another catalogue version, or other engine rules than the validated one's `engineVersion`):
 * a figure of another evaluation is never shown beside this one's coverage.
 */
@Component
class AreaScoresSource(
    private val evaluations: ObjectProvider<EvaluationResults>,
    private val scoring: AreaScoring,
) {
    fun of(framework: String, assessmentId: UUID, catalogueVersion: Int, engineVersion: String?): ClientDashboardAreas? {
        // The evaluation of the validated assessment the row shows, never a newer one still in review: the client sees validated results only.
        val evaluation = evaluations.ifAvailable?.of(framework, assessmentId) ?: return null
        if (evaluation.catalogueVersion != catalogueVersion) return null
        if (engineVersion != null && evaluation.engineVersion != engineVersion) return null
        return scoring.score(evaluation)?.let(::dashboardAreas)
    }

    private fun dashboardAreas(scores: AreaScores) = ClientDashboardAreas(
        mappingVersion = scores.mappingVersion,
        engineVersion = scores.engineVersion,
        unmappedControls = scores.unmappedControls,
        areas = scores.areas.map { ClientDashboardArea(it.area.id, it.coverage, it.evaluatedControls, it.compliantControls) },
    )
}
