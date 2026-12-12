/**
 * The consultant's work queue across every client (dashboard-reports#16): what needs them, why, how old it is and
 * where to go, from the one portfolio summary the server gives per client (ADR 0010), with no per-client calls.
 * Pure and deterministic; nothing here is a compliance verdict (RNF05), only workflow facts.
 *
 * Urgency rule (the order of the list): first by type, in the order of [TYPE_ORDER] (a validation the client waits
 * for, a late action, a falling score, failed automatic checks, a client with no results, a client gone quiet); within
 * a type the oldest first (an unknown age last); then by client name and id, so the order never changes between two
 * renders of the same data.
 */
import type { PortfolioClientSummaryDto } from '@alinha/api-client'
import type { HostOrganization } from '@alinha/plugin-sdk'
import { clientStatus, knownValue } from './portfolio'

export type WorkType = 'validation' | 'overdue' | 'score-drop' | 'failed-checks' | 'no-results' | 'inactive'

export const TYPE_ORDER: readonly WorkType[] = ['validation', 'overdue', 'score-drop', 'failed-checks', 'no-results', 'inactive']

export const TYPE_LABEL: Record<WorkType, string> = {
  validation: 'Validações',
  overdue: 'Ações em atraso',
  'score-drop': 'Descidas de cobertura',
  'failed-checks': 'Verificações falhadas',
  'no-results': 'Sem resultados',
  inactive: 'Sem atividade',
}

/** A client is quiet after this many days with no evaluation and no evidence. */
export const INACTIVE_DAYS = 14
/** A fall of at least this many percentage points over the trend window is worth a look. */
export const SCORE_DROP_POINTS = 3

/**
 * A client's summary with the optional `nextDueOn` and `ownerName` of the contract, declared here until the API client
 * is regenerated: the date of its most urgent late-or-next roadmap action and the name of whoever has it.
 */
export type WorkQueueSummary = PortfolioClientSummaryDto & { nextDueOn?: string | null; ownerName?: string | null }

export interface WorkItem {
  id: string
  type: WorkType
  tenantId: string
  client: string
  /** What to do. */
  title: string
  /** Why it is on the list. */
  why: string
  /** Whole days since it started waiting; null when the server cannot say. */
  ageDays: number | null
  label: string
  /** Absolute path. */
  to: string
  /**
   * Who has it: only a late-actions item has an owner, the one holding the client's most urgent action. Null is
   * "Sem responsável"; nothing is invented.
   */
  owner: string | null
  /** The deadline of that action (`yyyy-MM-dd`); null is "Sem data": every other type has no date. */
  dueOn: string | null
  /** Absolute path where an owner is chosen. */
  assignTo: string
}

const DAY_MS = 86_400_000
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Whole days from [from] (ISO date-time) to [today] (`yyyy-MM-dd`); never negative; null without a date. */
export function ageInDays(from: string | null | undefined, today: string): number | null {
  if (!from) return null
  const days = Math.floor((Date.parse(today) - Date.parse(from.slice(0, 10))) / DAY_MS)
  return Number.isNaN(days) ? null : Math.max(days, 0)
}

/** What a rule says; the owner, the date and the absolute paths are filled in with the client. */
type Draft = Omit<WorkItem, 'id' | 'tenantId' | 'client' | 'to' | 'owner' | 'dueOn' | 'assignTo'> & {
  to: string
  assignTo?: string
  owner?: string | null
  dueOn?: string | null
}

const TEAM_PATH = 'team'

function drafts(summary: WorkQueueSummary | null, today: string): Draft[] {
  if (!summary) {
    return [{ type: 'no-results', title: 'Ainda sem resultados', why: 'A avaliação não foi submetida. Veja em que passo está o cliente.', ageDays: null, label: 'Ver passo', to: 'dashboard' }]
  }
  const out: Draft[] = []
  const pending = knownValue(summary, 'pendingValidations') ?? 0
  const overdue = knownValue(summary, 'overdueActions') ?? 0
  const quiet = ageInDays(summary.lastActivityAt, today)
  if (pending > 0) {
    out.push({
      type: 'validation', title: 'Validar a avaliação',
      why: 'Submetida e à espera da sua validação: o cliente ainda não vê os resultados.',
      ageDays: ageInDays(summary.lastAssessedAt, today), label: 'Validar', to: 'assessment/review',
    })
  }
  if (overdue > 0) {
    out.push({
      type: 'overdue', title: `${plural(overdue, 'ação', 'ações')} com o prazo ultrapassado`,
      why: 'O plano de ação está atrasado.', ageDays: null, label: 'Ver plano', to: 'assessment/roadmap', assignTo: 'assessment/roadmap',
      owner: summary.ownerName ?? null, dueOn: summary.nextDueOn ?? null,
    })
  }
  if (summary.scoreDeltaPoints != null && summary.scoreDeltaPoints <= -SCORE_DROP_POINTS) {
    out.push({
      type: 'score-drop', title: `A cobertura desceu ${plural(-summary.scoreDeltaPoints, 'ponto', 'pontos')}`,
      why: 'Em comparação com o mês passado. Veja o que mudou.', ageDays: null, label: 'Ver cliente', to: 'dashboard',
    })
  }
  if (summary.failedChecks) {
    out.push({
      type: 'failed-checks', title: plural(summary.failedChecks, 'verificação automática falhou', 'verificações automáticas falharam'),
      why: 'São falhas técnicas encontradas nos sistemas do cliente.', ageDays: quiet, label: 'Ver cliente', to: 'dashboard',
    })
  }
  if (clientStatus(summary) === 'not-assessed' && summary.failedChecks === 0) {
    out.push({ type: 'no-results', title: 'Ainda sem resultados', why: 'A avaliação não foi submetida. Veja em que passo está o cliente.', ageDays: null, label: 'Ver passo', to: 'dashboard' })
  }
  if (quiet !== null && quiet >= INACTIVE_DAYS) {
    out.push({
      type: 'inactive', title: `Sem atividade há ${plural(quiet, 'dia', 'dias')}`,
      why: 'Nenhuma avaliação nem recolha de provas. Vale a pena falar com o cliente.', ageDays: quiet, label: 'Ver cliente', to: 'dashboard',
    })
  }
  return out
}

const rank = (type: WorkType) => TYPE_ORDER.indexOf(type)

/** The queue, most urgent first (see the rule above). [today] is `yyyy-MM-dd`. */
export function buildWorkQueue(
  organizations: readonly HostOrganization[],
  items: readonly WorkQueueSummary[],
  today: string,
): WorkItem[] {
  const byTenant = new Map(items.map((s) => [s.tenantId, s]))
  return organizations
    .flatMap((organization) => {
      const path = `/portfolio/${encodeURIComponent(organization.slug)}`
      return drafts(byTenant.get(organization.id) ?? null, today).map((d): WorkItem => ({
        ...d,
        id: `${d.type}-${organization.id}`,
        tenantId: organization.id,
        client: organization.name,
        to: `${path}/${d.to}`,
        owner: d.owner ?? null,
        dueOn: d.dueOn ?? null,
        assignTo: `${path}/${d.assignTo ?? TEAM_PATH}`,
      }))
    })
    .sort((a, b) =>
      rank(a.type) - rank(b.type)
      || (b.ageDays ?? -1) - (a.ageDays ?? -1)
      || a.client.localeCompare(b.client, 'pt')
      || a.id.localeCompare(b.id))
}

/** How many items each type has, for the filters; types with none are present with 0. */
export function countByType(queue: readonly WorkItem[]): Record<WorkType, number> {
  const counts = Object.fromEntries(TYPE_ORDER.map((t) => [t, 0])) as Record<WorkType, number>
  queue.forEach((i) => { counts[i.type] += 1 })
  return counts
}

/** How many items each client has, by organization id. */
export function countByClient(queue: readonly WorkItem[]): Map<string, number> {
  const counts = new Map<string, number>()
  queue.forEach((i) => counts.set(i.tenantId, (counts.get(i.tenantId) ?? 0) + 1))
  return counts
}
