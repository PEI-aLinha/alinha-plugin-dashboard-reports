-- The Compliance Engine version that produced each evaluation's coverage and open gaps (dashboard-reports#4, NFR05):
-- the client dashboard shows which rules the figures come from. Copied from AssessmentEvaluated (assessment#50).
-- Null for an evaluation projected before this column, or published before the event carried it.
alter table dashboardreports.assessment_summary
    add column engine_version text;
