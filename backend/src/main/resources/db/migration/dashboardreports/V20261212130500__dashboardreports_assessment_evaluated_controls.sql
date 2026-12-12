-- How many controls the Compliance Engine evaluated (the denominator of coverage), for "N of M controls" on the
-- client's dashboard. Copied from AssessmentEvaluated (never computed here, NFR05). Null for rows projected before the
-- event carried it: no backfill is assumed, a replay or the next evaluation fills it.
alter table dashboardreports.assessment_summary
    add column evaluated_controls integer check (evaluated_controls >= 1);
