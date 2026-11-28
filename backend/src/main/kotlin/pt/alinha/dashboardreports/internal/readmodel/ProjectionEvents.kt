package pt.alinha.dashboardreports.internal.readmodel

import pt.alinha.pluginapi.TenantId
import java.time.Instant
import java.util.UUID

/**
 * What the read models are built from (dashboard-reports#2). This plugin's own copies of the other plugins' domain
 * events, with the fields the projection uses: the listeners turn each real event into one of these, so the
 * projection, its replay and its tests do not depend on where the real event classes live.
 */
sealed interface ProjectionEvent {
    val tenantId: TenantId
    val occurredAt: Instant
}

/** From assessment's `AssessmentEvaluated`. */
data class AssessmentWasEvaluated(
    override val tenantId: TenantId,
    val assessmentId: UUID,
    val framework: String,
    val catalogueVersion: Int,
    override val occurredAt: Instant,
) : ProjectionEvent

/** From assessment's `RoadmapValidated` (assessment#8). */
data class RoadmapWasValidated(
    override val tenantId: TenantId,
    val assessmentId: UUID,
    val roadmapId: UUID,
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
    val outcome: String,
    val strength: String,
    override val occurredAt: Instant,
) : ProjectionEvent

/** From organization's `ConsultantAssigned` (organization#5). */
data class ConsultantWasAssigned(
    override val tenantId: TenantId,
    val organizationId: UUID,
    val consultantId: String,
    override val occurredAt: Instant,
) : ProjectionEvent
