import type { PortfolioClientSummaryDto } from '@alinha/api-client'
import type { HostOrganization } from '@alinha/plugin-sdk'

/** One client of the portfolio, with its numbers when it has any (`summary` is null before the first assessment). */
export interface PortfolioRow {
  organization: HostOrganization
  summary: PortfolioClientSummaryDto | null
}

export type ClientStatus = 'attention' | 'not-assessed' | 'assessed' | 'up-to-date'

/** A figure of the summary: the server may name one as `unavailable` (not known yet), and its value then means nothing. */
export type PortfolioFigure = NonNullable<PortfolioClientSummaryDto['unavailable']>[number]

/** Whether the server knows [figure] for this client (ADR 0010): an unavailable one is shown as "—", never as 0. */
export function isKnown(summary: PortfolioClientSummaryDto, figure: PortfolioFigure): boolean {
  return !summary.unavailable?.includes(figure)
}

/** The figure's value, or null when the server cannot know it yet. */
export function knownValue<K extends PortfolioFigure>(summary: PortfolioClientSummaryDto, figure: K): PortfolioClientSummaryDto[K] | null {
  return isKnown(summary, figure) ? summary[figure] : null
}

/**
 * Attention rules (dashboard-reports#3): a client needs the consultant when a roadmap waits for their validation or a
 * roadmap action is overdue. These are workflow rules over counts, not a compliance verdict: whether a control is in
 * place comes only from the Compliance Engine (NFR05), which is why "up to date" says nothing about compliance.
 */
export function clientStatus(summary: PortfolioClientSummaryDto | null): ClientStatus {
  if (summary && ((knownValue(summary, 'pendingValidations') ?? 0) > 0 || (knownValue(summary, 'overdueActions') ?? 0) > 0)) {
    return 'attention'
  }
  // A coverage the server cannot know yet still belongs to an evaluated client.
  if (!summary || (summary.coverage === null && isKnown(summary, 'coverage'))) return 'not-assessed'
  // With neither count known, "up to date" would claim that nothing is pending.
  return hasWorkflowCounts(summary) ? 'up-to-date' : 'assessed'
}

/** Whether the server knows at least one of the counts the attention rules read. */
export function hasWorkflowCounts(summary: PortfolioClientSummaryDto): boolean {
  return isKnown(summary, 'pendingValidations') || isKnown(summary, 'overdueActions')
}

const STATUS_ORDER: Record<ClientStatus, number> = { attention: 0, 'not-assessed': 1, assessed: 2, 'up-to-date': 2 }

/**
 * Every client of the session's portfolio, joined with the summary the backend has for it, in the order the consultant
 * should look at them: those needing attention first, then those never assessed, then the rest by lowest coverage
 * (an unknown coverage goes after the known ones). Ties go by name. Summaries for an organization the session does not list are ignored (the token is the authority).
 */
export function portfolioRows(organizations: readonly HostOrganization[], items: readonly PortfolioClientSummaryDto[]): PortfolioRow[] {
  const byTenant = new Map(items.map((s) => [s.tenantId, s]))
  return organizations
    .map((organization) => ({ organization, summary: byTenant.get(organization.id) ?? null }))
    .sort((a, b) => {
      const sa = clientStatus(a.summary)
      const sb = clientStatus(b.summary)
      return (
        STATUS_ORDER[sa] - STATUS_ORDER[sb] ||
        byCoverage(a.summary?.coverage ?? null, b.summary?.coverage ?? null) ||
        a.organization.name.localeCompare(b.organization.name, 'pt')
      )
    })
}

/** Lowest coverage first; an unknown coverage (null) after every known one, since it is not "0 %". */
function byCoverage(a: number | null, b: number | null): number {
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1
  return a - b
}

/** Why a client needs attention, in plain Portuguese ("2 validações pendentes · 1 ação em atraso"). */
export function attentionReasons(summary: PortfolioClientSummaryDto | null): string | null {
  if (!summary) return null
  const reasons: string[] = []
  const pending = knownValue(summary, 'pendingValidations') ?? 0
  const overdue = knownValue(summary, 'overdueActions') ?? 0
  if (pending > 0) reasons.push(pending === 1 ? '1 validação pendente' : `${pending} validações pendentes`)
  if (overdue > 0) reasons.push(overdue === 1 ? '1 ação em atraso' : `${overdue} ações em atraso`)
  return reasons.length ? reasons.join(' · ') : null
}
