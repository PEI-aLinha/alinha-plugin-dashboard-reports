-- The compliance coverage of each validated framework, once a day (the daily job) and when the roadmap is validated or
-- the live state changes (dashboard-reports#12). Copied from the read model, which copies the Compliance Engine's
-- figure: nothing here is computed. One row per tenant, framework and day: a later snapshot of the same day replaces
-- the earlier one, so a burst of events leaves one point.
create table dashboardreports.score_snapshot (
    id             uuid primary key,
    tenant_id      uuid             not null,
    framework      text             not null check (char_length(framework) <= 50),
    snapshot_date  date             not null,
    coverage       double precision not null check (coverage >= 0 and coverage <= 1),
    open_gaps      integer          check (open_gaps >= 0),
    assessment_id  uuid             not null,
    version        bigint           not null default 0,
    constraint score_snapshot_uq unique (tenant_id, framework, snapshot_date)
);
