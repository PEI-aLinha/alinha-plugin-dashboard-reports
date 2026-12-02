package pt.alinha.dashboardreports.internal.readmodel

import org.springframework.data.jpa.repository.Modifying
import org.springframework.data.jpa.repository.Query
import org.springframework.data.repository.Repository
import pt.alinha.pluginapi.EvidenceOutcome
import java.time.Instant
import java.util.UUID

/*
 * Plain Repositories, not JpaRepository: no findById, every lookup is a derived or JPQL query and so carries
 * Hibernate's tenant restriction. All of them see only the current tenant (TenantOwnedEntity).
 */

interface AssessmentSummaryRepository : Repository<AssessmentSummaryEntity, UUID> {
    fun save(entity: AssessmentSummaryEntity): AssessmentSummaryEntity
    fun findOneByAssessmentId(assessmentId: UUID): AssessmentSummaryEntity?
    fun existsByFrameworkAndEvaluatedAtAfter(framework: String, evaluatedAt: Instant): Boolean

    /** One row per framework: its most recently evaluated assessment, the greatest assessment id on a tie. */
    @Query(
        """select a from AssessmentSummaryEntity a
           where a.framework is not null and a.evaluatedAt is not null and a.catalogueVersion is not null
             and not exists (
               select 1 from AssessmentSummaryEntity n
               where n.framework = a.framework and n.catalogueVersion is not null
                 and (n.evaluatedAt > a.evaluatedAt
                      or (n.evaluatedAt = a.evaluatedAt and n.assessmentId > a.assessmentId)))
           order by a.framework""",
    )
    fun latestPerFramework(): List<AssessmentSummaryEntity>

    @Modifying
    @Query("delete from AssessmentSummaryEntity")
    fun deleteAllOfTenant()
}

interface RiskEntryRepository : Repository<RiskEntryEntity, UUID> {
    fun save(entity: RiskEntryEntity): RiskEntryEntity
    fun existsByRiskId(riskId: UUID): Boolean
    fun countBy(): Long

    @Modifying
    @Query("delete from RiskEntryEntity")
    fun deleteAllOfTenant()
}

interface EvidenceEntryRepository : Repository<EvidenceEntryEntity, UUID> {
    fun save(entity: EvidenceEntryEntity): EvidenceEntryEntity
    fun findOneByProviderAndEvidenceId(provider: String, evidenceId: UUID): EvidenceEntryEntity?
    fun findAllBy(): List<EvidenceEntryEntity>
    fun countByOutcome(outcome: EvidenceOutcome): Long

    @Query("select max(e.collectedAt) from EvidenceEntryEntity e")
    fun lastCollectedAt(): Instant?

    @Modifying
    @Query("delete from EvidenceEntryEntity")
    fun deleteAllOfTenant()
}

interface ConsultantAssignmentRepository : Repository<ConsultantAssignmentEntity, UUID> {
    fun save(entity: ConsultantAssignmentEntity): ConsultantAssignmentEntity
    fun findFirstBy(): ConsultantAssignmentEntity?

    @Modifying
    @Query("delete from ConsultantAssignmentEntity")
    fun deleteAllOfTenant()
}
