package pt.alinha.dashboardreports.internal.readmodel

import pt.alinha.pluginapi.EvidenceOutcome
import pt.alinha.pluginapi.EvidenceStrength
import pt.alinha.pluginapi.TenantId
import java.time.Instant
import java.util.UUID

/**
 * What the read models are built from (dashboard-reports#2). This plugin's own copies of the other plugins' domain
 * events, with the fields the projection uses: the listeners turn each real event into one of these, so the
 * projection, its replay and its tests do not depend on where the real event classes live. Only the fields a read
 * model query reads: the rest is read through the publishing plugin's api.
 */
sealed interface ProjectionEvent {
    val tenantId: TenantId
    val occurredAt: Instant
}

/**
 * From assessment's `AssessmentEvaluated`, with the Compliance Engine's [coverage] (0..1), [openGaps] (controls not
 * compliant) and [engineVersion], as the event carries them (assessment#50); null when the event has none.
 * [evaluatedControls] is the engine's denominator (the controls it evaluated), for "N of M controls".
 */
data class AssessmentWasEvaluated(
    override val tenantId: TenantId,
    val assessmentId: UUID,
    val framework: String,
    val catalogueVersion: Int,
    override val occurredAt: Instant,
    val coverage: Double? = null,
    val openGaps: Int? = null,
    val engineVersion: String? = null,
    val evaluatedControls: Int? = null,
) : ProjectionEvent

/** From assessment's `RoadmapValidated` (assessment#8): [validatedBy] is the consultant's token `sub`. */
data class RoadmapWasValidated(
    override val tenantId: TenantId,
    val assessmentId: UUID,
    val validatedBy: String,
    override val occurredAt: Instant,
) : ProjectionEvent

/** From risk-assets' `RiskRegistered`. */
data class RiskWasRegistered(
    override val tenantId: TenantId,
    val riskId: UUID,
    override val occurredAt: Instant,
) : ProjectionEvent

/** From the plugin-api's `EvidenceCollected` (PEI-aLinha/alinha#164). */
data class EvidenceWasCollected(
    override val tenantId: TenantId,
    val provider: String,
    val evidenceId: UUID,
    val controlIds: Set<String>,
    val outcome: EvidenceOutcome,
    val strength: EvidenceStrength,
    override val occurredAt: Instant,
) : ProjectionEvent

/**
 * From the plugin-api's `EvidenceWithdrawn`: [provider] no longer stands behind anything it collected up to
 * [occurredAt] (inclusive, as in assessment).
 */
data class EvidenceWasWithdrawn(
    override val tenantId: TenantId,
    val provider: String,
    override val occurredAt: Instant,
) : ProjectionEvent

/** From organization's `ConsultantAssigned` (organization#5). */
data class ConsultantWasAssigned(
    override val tenantId: TenantId,
    val consultantId: String,
    override val occurredAt: Instant,
) : ProjectionEvent
