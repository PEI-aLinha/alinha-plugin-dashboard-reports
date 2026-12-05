import type { components } from '@alinha/api-client'

export type ClientDashboard = components['schemas']['ClientDashboard']
export type DashboardFramework = components['schemas']['ClientDashboardFramework']
export type DashboardEvidence = components['schemas']['ClientDashboardEvidence']
/**
 * What this page needs of a risk of Risk & Assets' register (`GET /api/risk-assets/risks`). `plainLanguage` comes with
 * alinha#196; until then it is absent and the technical name shows.
 */
export interface Risk {
  id: string
  threat: string
  plainLanguage?: string | null
  level: 'low' | 'medium' | 'high'
}

/**
 * What this page needs of the assessment plugin's roadmap (`GET /api/assessment/roadmap`, alinha#198). Only these
 * fields, so the page keeps working while that contract settles.
 */
export interface RoadmapAction {
  id: string
  title: string
  dueOn: string | null
  rank: number
}
export interface Roadmap {
  actions: RoadmapAction[]
}

export const SUMMARY_PATH = '/dashboard-reports/summary'
export const ROADMAP_PATH = '/assessment/roadmap'
/** Risk & Assets lists the register highest score first: the first page is the top risks. */
export const TOP_RISKS = 3
export const TOP_RISKS_PATH = `/risk-assets/risks?page=0&pageSize=${TOP_RISKS}`
export const NEXT_DEADLINES = 3

/** A figure the read models cannot know yet (null in the contract): "—", never 0. */
export const UNKNOWN = '—'

const FRAMEWORKS: Record<string, string> = {
  'nis2-qnrcs': 'NIS2 (QNRCS)',
  'soc-cmm': 'Maturidade do SOC (SOC-CMM)',
}
export const frameworkLabel = (id: string) => FRAMEWORKS[id] ?? id

const PROVIDERS: Record<string, string> = {
  'code-repository': 'Repositório de código',
  'external-surface': 'Site e domínio',
}
/** Never the provider's id on screen: an unknown one is "Outra integração". */
export const providerLabel = (id: string) => PROVIDERS[id] ?? 'Outra integração'

/**
 * `0.666…` → `67`. Never 100 while something is still missing: `0.996` is `99`, and so is a coverage of 1 next to
 * [openGaps] above 0, whatever the engine counts. A full bar always means every measure is met.
 */
export function coveragePercent(coverage: number, openGaps?: number | null): number {
  const percent = Math.round(coverage * 100)
  const missing = coverage < 1 || (openGaps ?? 0) > 0
  return percent === 100 && missing ? 99 : percent
}

/** `0.666…` → `67%`; unknown → "—". */
export function coverageText(coverage: number | null | undefined, openGaps?: number | null): string {
  return coverage === null || coverage === undefined ? UNKNOWN : `${coveragePercent(coverage, openGaps)}%`
}

export interface Deadlines {
  /** Every action whose deadline has passed, oldest first: they never take the place of the upcoming ones. */
  overdue: RoadmapAction[]
  /** The next [count] actions due from [today] on, soonest first (equal dates in roadmap order). */
  upcoming: RoadmapAction[]
}

/**
 * The roadmap's deadlines as of [today]: the overdue ones apart, so three missed deadlines never hide the one due
 * tomorrow, and the next [count] upcoming ones. Actions without a deadline are left out.
 */
export function deadlines(actions: readonly RoadmapAction[], today: string, count = NEXT_DEADLINES): Deadlines {
  const dated = actions
    .filter((a): a is RoadmapAction & { dueOn: string } => a.dueOn !== null)
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.rank - b.rank)
  return {
    overdue: dated.filter((a) => a.dueOn < today),
    upcoming: dated.filter((a) => a.dueOn >= today).slice(0, count),
  }
}

/** What the client reads as the risk's name: the plain sentence when the consultant wrote one. */
export const riskTitle = (risk: Pick<Risk, 'threat' | 'plainLanguage'>): string => risk.plainLanguage?.trim() || risk.threat

/** The platform's time zone: deadlines are Portuguese dates, whatever the browser's clock says. */
const TIME_ZONE = 'Europe/Lisbon'

/** Today as `yyyy-MM-dd` in Lisbon, to compare with `dueOn`. */
export function todayIso(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}
