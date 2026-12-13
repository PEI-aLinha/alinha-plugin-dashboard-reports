package pt.alinha.dashboardreports.internal.history

import org.slf4j.LoggerFactory
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component
import pt.alinha.core.tenant.TenantJobs

/**
 * The daily point of every organization's score (dashboard-reports#12): the "time" actor. Each organization runs as
 * itself ([TenantJobs]); the day's point is replaced if one exists, so running twice, or on two instances, leaves one.
 */
@Component
class ScoreSnapshotJob(private val jobs: TenantJobs, private val snapshots: ScoreSnapshots) {
    private val log = LoggerFactory.getLogger(javaClass)

    @Scheduled(cron = "\${alinha.dashboard-reports.snapshots.cron:0 30 2 * * *}", zone = "Europe/Lisbon")
    fun run() {
        val failed = jobs.forEachTenant { snapshots.recordCurrent(ScoreSnapshots.today()) }
        if (failed.isNotEmpty()) log.warn("Score snapshots failed for {} organizations; retried tomorrow", failed.size)
    }
}
