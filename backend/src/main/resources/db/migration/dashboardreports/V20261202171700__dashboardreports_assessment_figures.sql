-- The Compliance Engine's figures of each evaluation (dashboard-reports#26, #23), for the portfolio dashboard: the
-- share of evaluated controls in place and how many are not. Copied from the engine's stored result when
-- AssessmentEvaluated arrives (never computed here, NFR05). Null when the result was not available.
alter table dashboardreports.assessment_summary
    add column coverage  double precision check (coverage >= 0 and coverage <= 1),
    add column open_gaps integer          check (open_gaps >= 0);
