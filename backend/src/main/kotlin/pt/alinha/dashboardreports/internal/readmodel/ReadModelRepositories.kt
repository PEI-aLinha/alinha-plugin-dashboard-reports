package pt.alinha.dashboardreports.internal.readmodel

import jakarta.persistence.LockModeType
import org.springframework.data.jpa.repository.Lock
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

    /**
     * The same row, locked until the transaction ends ([ReadModelProjector]): a concurrent delivery of the same
     * assessment waits for whoever holds it and then reads the committed version, instead of both reading it and
     * racing to commit.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select a from AssessmentSummaryEntity a where a.assessmentId = :assessmentId")
    fun findLockedByAssessmentId(assessmentId: UUID): AssessmentSummaryEntity?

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

    /**
     * One row per framework: its most recently evaluated assessment that the consultant validated, the greatest
     * assessment id on a tie. A newer evaluation still under review never hides it (the client dashboard, #4).
     */
    @Query(
        """select a from AssessmentSummaryEntity a
           where a.framework is not null and a.evaluatedAt is not null and a.catalogueVersion is not null
             and a.validatedAt is not null
             and not exists (
               select 1 from AssessmentSummaryEntity n
               where n.framework = a.framework and n.catalogueVersion is not null and n.validatedAt is not null
                 and n.evaluatedAt is not null
                 and (n.evaluatedAt > a.evaluatedAt
                      or (n.evaluatedAt = a.evaluatedAt and n.assessmentId > a.assessmentId)))
           order by a.framework""",
    )
    fun latestValidatedPerFramework(): List<AssessmentSummaryEntity>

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

/**
 * Evidence [e] belongs to its provider's latest run. Providers mint a new evidence id for every check on every run and
 * publish a whole run at one instant, so earlier runs are history: a check that failed then and passes now must not
 * still count. Decided when reading, so the order events arrive in does not matter.
 *
 * shortcut: it relies on one run per provider covering everything (one connection per tenant today). A provider that
 * publishes partial runs needs a run or check key on EvidenceCollected.
 */
private const val FROM_LATEST_RUN =
    "e.collectedAt = (select max(n.collectedAt) from EvidenceEntryEntity n where n.provider = e.provider)"

/**
 * Evidence [e] was collected after its provider last withdrew it (`EvidenceWithdrawn`): the same rule as assessment's
 * (`collectedAt > withdrawnAt`), so what the dashboards count is what the engine counts. If the latest run is
 * withdrawn, so are the earlier ones: nothing of that provider stands until it collects again.
 */
private const val NOT_WITHDRAWN =
    "not exists (select 1 from ProviderWithdrawalEntity w where w.provider = e.provider and w.withdrawnAt >= e.collectedAt)"

private const val CURRENT = "$FROM_LATEST_RUN and $NOT_WITHDRAWN"

interface EvidenceEntryRepository : Repository<EvidenceEntryEntity, UUID> {
    fun save(entity: EvidenceEntryEntity): EvidenceEntryEntity

    /** The row locked for the projection (see [AssessmentSummaryRepository.findLockedByAssessmentId]). */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select e from EvidenceEntryEntity e where e.provider = :provider and e.evidenceId = :evidenceId")
    fun findLockedByProviderAndEvidenceId(provider: String, evidenceId: UUID): EvidenceEntryEntity?

    @Query("select e from EvidenceEntryEntity e where $CURRENT")
    fun findCurrent(): List<EvidenceEntryEntity>

    @Query("select count(e) from EvidenceEntryEntity e where e.outcome = :outcome and $CURRENT")
    fun countCurrent(outcome: EvidenceOutcome): Long

    @Query("select max(e.collectedAt) from EvidenceEntryEntity e where $NOT_WITHDRAWN")
    fun lastCollectedAt(): Instant?

    /** Each provider's latest run, counted in the database, ordered by provider (the client dashboard, #4). */
    @Query(
        """select new pt.alinha.dashboardreports.internal.readmodel.ProviderRun(
             e.provider,
             sum(case when e.outcome = pt.alinha.pluginapi.EvidenceOutcome.SATISFIED then 1L else 0L end),
             sum(case when e.outcome = pt.alinha.pluginapi.EvidenceOutcome.NOT_SATISFIED then 1L else 0L end),
             max(e.collectedAt))
           from EvidenceEntryEntity e where $CURRENT
           group by e.provider order by e.provider""",
    )
    fun latestRunPerProvider(): List<ProviderRun>

    @Modifying
    @Query("delete from EvidenceEntryEntity")
    fun deleteAllOfTenant()
}

interface ProviderWithdrawalRepository : Repository<ProviderWithdrawalEntity, UUID> {
    fun save(entity: ProviderWithdrawalEntity): ProviderWithdrawalEntity

    /** The row locked for the projection (see [AssessmentSummaryRepository.findLockedByAssessmentId]). */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select w from ProviderWithdrawalEntity w where w.provider = :provider")
    fun findLockedByProvider(provider: String): ProviderWithdrawalEntity?

    @Modifying
    @Query("delete from ProviderWithdrawalEntity")
    fun deleteAllOfTenant()
}

/** One provider's latest run of evidence: how many checks passed and failed, and when it ran. */
data class ProviderRun(val provider: String, val satisfied: Long, val notSatisfied: Long, val collectedAt: Instant)

interface ConsultantAssignmentRepository : Repository<ConsultantAssignmentEntity, UUID> {
    fun save(entity: ConsultantAssignmentEntity): ConsultantAssignmentEntity
    fun findFirstBy(): ConsultantAssignmentEntity?

    /** The row locked for the projection (see [AssessmentSummaryRepository.findLockedByAssessmentId]). */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select c from ConsultantAssignmentEntity c")
    fun findLocked(): ConsultantAssignmentEntity?

    @Modifying
    @Query("delete from ConsultantAssignmentEntity")
    fun deleteAllOfTenant()
}
