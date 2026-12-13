-- EvidenceWithdrawn: the last time each provider withdrew its evidence for the organization. Evidence the provider
-- collected up to then no longer counts (same rule as assessment.evidence_withdrawal); it counts again once the
-- provider collects after it. The evidence rows are kept, the readers filter on collected_at.
create table dashboardreports.evidence_withdrawal (
    id           uuid primary key,
    tenant_id    uuid        not null,
    provider     text        not null check (char_length(provider) <= 63),
    withdrawn_at timestamptz not null,
    version      bigint      not null default 0,
    constraint evidence_withdrawal_uq unique (tenant_id, provider)
);
