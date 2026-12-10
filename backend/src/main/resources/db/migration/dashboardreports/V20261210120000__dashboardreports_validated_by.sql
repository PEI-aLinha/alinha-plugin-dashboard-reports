-- Who validated each roadmap (dashboard-reports#5, US17): the PDF report names the consultant who approved the
-- results and the roadmap, so the board and the auditors know who took the decision. Their token `sub`, as
-- RoadmapValidated carries it; the name is read from the identity provider when the report is made (UserDirectory),
-- never stored here. Null for a validation projected before this column, or when the event carried no subject.
alter table dashboardreports.assessment_summary
    add column validated_by text check (char_length(validated_by) <= 255);
