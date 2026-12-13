import type { components } from '@alinha/api-client'
import { TIME_ZONE } from '@alinha/plugin-sdk'

/** `evaluatedControls` is optional in the contract (null or absent when unknown); declared here until the client is regenerated. */
export type DashboardFramework = components['schemas']['ClientDashboardFramework'] & { evaluatedControls?: number | null }
export type ClientDashboard = Omit<components['schemas']['ClientDashboard'], 'frameworks'> & { frameworks: DashboardFramework[] }
export type DashboardEvidence = components['schemas']['ClientDashboardEvidence']
type Schemas = components['schemas']
/** What this page reads of a risk of Risk & Assets' register (`GET /api/risk-assets/risks`). */
export type Risk = Pick<Schemas['Risk'], 'id' | 'threat' | 'plainLanguage' | 'level'>
/** What this page reads of a roadmap action (`GET /api/assessment/roadmap`). */
export type RoadmapAction = Pick<Schemas['RoadmapAction'], 'id' | 'title' | 'dueOn' | 'rank' | 'status' | 'assigneeId'>
export interface Roadmap {
  actions: RoadmapAction[]
}
/** One framework's current roadmap (`GET /api/assessment/roadmaps`), with the catalogue's own title (RNF18). */
export type RoadmapSummary = Pick<Schemas['RoadmapSummary'], 'framework' | 'frameworkTitle' | 'validated'>
/** A roadmap action and its roadmap's framework title: the card shows the deadlines of every framework together. */
export type FrameworkAction = RoadmapAction & { frameworkTitle: string; framework?: string }

export const SUMMARY_PATH = '/dashboard-reports/summary'
/** One roadmap per framework (assessment#6): the list, then each framework's own roadmap. */
export const ROADMAPS_PATH = '/assessment/roadmaps'
export const roadmapPath = (framework: string) => `/assessment/roadmap?framework=${encodeURIComponent(framework)}`
/** Risk & Assets lists the register highest score first: the first page is the top risks. */
export const TOP_RISKS = 3
export const TOP_RISKS_PATH = `/risk-assets/risks?page=0&pageSize=${TOP_RISKS}`
export const NEXT_DEADLINES = 3

/** A figure the read models cannot know yet (null in the contract): "—", never 0. */
export const UNKNOWN = '—'

const FRAMEWORKS: Record<string, string> = {
  'nis2-qnrcs': 'NIS2 (QNRCS)',
  'soc-cmm': 'Maturidade do SOC (SOC-CMM)',
  'essential-practices': 'Boas práticas essenciais',
}
/** Never the framework's id on screen: an unknown one is "Outro referencial". */
export const frameworkLabel = (id: string) => FRAMEWORKS[id] ?? 'Outro referencial'

const PROVIDERS: Record<string, string> = {
  'code-repository': 'Repositório de código',
  'external-surface': 'Site e domínio',
}
/** Never the provider's id on screen: an unknown one is "Outra integração". */
export const providerLabel = (id: string) => PROVIDERS[id] ?? 'Outra integração'

/**
 * The Compliance Engine's coverage as a whole percentage, rounded down: `0.666…` → `66`, `0.996` → `99`. Only the
 * engine's own 1 is `100`. Rounding down never shows more than the engine computed; nothing else is changed (NFR05).
 */
export function coveragePercent(coverage: number): number {
  // The epsilon only undoes binary float error (0.29 * 100 is 28.999…): it never lifts a real 0.996 to 100.
  return Math.floor(coverage * 100 + 1e-9)
}

/** `0.666…` → `66%`; unknown → "—". */
export function coverageText(coverage: number | null | undefined): string {
  return coverage === null || coverage === undefined ? UNKNOWN : `${coveragePercent(coverage)}%`
}

export interface Deadlines<A extends RoadmapAction = RoadmapAction> {
  /** Every action whose deadline has passed, oldest first: they never take the place of the upcoming ones. */
  overdue: A[]
  /** The next [count] actions due from [today] on, soonest first (equal dates in roadmap order). */
  upcoming: A[]
}

/**
 * The roadmap's deadlines as of [today]: the overdue ones apart, so three missed deadlines never hide the one due
 * tomorrow, and the next [count] upcoming ones. Actions without a deadline, or already done, are left out. `dueOn` is
 * the date in force: the organization's own when it chose one.
 */
export function deadlines<A extends RoadmapAction>(actions: readonly A[], today: string, count = NEXT_DEADLINES): Deadlines<A> {
  const dated = actions
    .filter((a): a is A & { dueOn: string } => a.dueOn !== null && a.status !== 'done')
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.rank - b.rank)
  return {
    overdue: dated.filter((a) => a.dueOn < today),
    upcoming: dated.filter((a) => a.dueOn >= today).slice(0, count),
  }
}

/** What the client reads as the risk's name: the plain sentence when the consultant wrote one. */
export const riskTitle = (risk: Pick<Risk, 'threat' | 'plainLanguage'>): string => risk.plainLanguage?.trim() || risk.threat

/**
 * Today as `yyyy-MM-dd` in the platform's time zone (deadlines are Portuguese dates, whatever the browser's clock
 * says), to compare with `dueOn`. Built from the parts, not from a locale's date format, which browsers have changed.
 */
export function todayIso(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now)
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)!.value
  return `${part('year')}-${part('month')}-${part('day')}`
}
