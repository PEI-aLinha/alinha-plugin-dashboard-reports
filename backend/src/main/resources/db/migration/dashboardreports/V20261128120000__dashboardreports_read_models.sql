-- Read models built from other plugins' domain events (dashboard-reports#2, FR26, FR27). Only ids, statuses and dates,
-- as the events carry: anything else is read through the publisher's api. Every row is rebuilt by replaying the
-- events (ProjectionReplay), so these tables hold nothing that is not in an event.

-- One row per assessment: AssessmentEvaluated fills the evaluation, RoadmapValidated the validation. Either may come
-- first, so every column but the ids is nullable, and each event only touches its own columns.
create table dashboardreports.assessment_summary (
    id                   uuid primary key,
    tenant_id            uuid        not null,
    assessment_id        uuid        not null,
    framework            text        check (char_length(framework) <= 50),
    catalogue_version    integer     check (catalogue_version >= 1),
    evaluated_at         timestamptz,
    roadmap_id           uuid,
    validated_by         text        check (char_length(validated_by) <= 255),
    validated_at         timestamptz,
    constraint assessment_summary_uq unique (tenant_id, assessment_id)
);
create index assessment_summary_framework_idx on dashboardreports.assessment_summary (tenant_id, framework, evaluated_at desc);

-- RiskRegistered: which risks exist, for counts and the top-risks widget (risk-assets api for the details).
create table dashboardreports.risk_entry (
    id            uuid primary key,
    tenant_id     uuid        not null,
    risk_id       uuid        not null,
    registered_at timestamptz not null,
    constraint risk_entry_uq unique (tenant_id, risk_id)
);

-- EvidenceCollected: the latest outcome of each piece of evidence, and the controls it covers.
create table dashboardreports.evidence_entry (
    id           uuid primary key,
    tenant_id    uuid        not null,
    provider     text        not null check (char_length(provider) <= 63),
    evidence_id  uuid        not null,
    outcome      text        not null check (outcome in ('SATISFIED', 'NOT_SATISFIED')),
    strength     text        not null check (char_length(strength) <= 40),
    control_ids  text[]      not null check (cardinality(control_ids) >= 1),
    collected_at timestamptz not null,
    constraint evidence_entry_uq unique (tenant_id, provider, evidence_id)
);

-- ConsultantAssigned: the organization's current consultant (a reassignment replaces it).
create table dashboardreports.consultant_assignment (
    id              uuid primary key,
    tenant_id       uuid        not null,
    organization_id uuid        not null,
    consultant_id   text        not null check (char_length(consultant_id) <= 255),
    assigned_at     timestamptz not null,
    constraint consultant_assignment_uq unique (tenant_id)
);
