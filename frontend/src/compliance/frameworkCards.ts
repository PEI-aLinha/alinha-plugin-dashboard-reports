/**
 * The framework cards of the client home: per framework the coverage, the measures still to meet and, only when the
 * roadmap is known, how many actions are late or due soon. Counts only; every figure is the Compliance Engine's or
 * the roadmap's own (RNF05). The total of controls is not in the read model, so there is no "N de M" here.
 */
import { coveragePercent, coverageText, frameworkLabel, type DashboardFramework, type FrameworkAction } from './compliance'

/** An action is "due soon" when its deadline is today or within this many days. */
export const DUE_SOON_DAYS = 14

const DAY_MS = 86_400_000

export interface FrameworkCard {
  framework: string
  label: string
  /** Whole percent, rounded down; null when unknown. */
  percent: number | null
  coverageText: string
  /** Measures still to meet; null when unknown. */
  gaps: number | null
  /** Null when the framework's roadmap is not known: the part is left out, never shown as 0. */
  overdue: number | null
  dueSoon: number | null
  /** Relative to the client area. */
  to: string
}

const addDays = (day: string, days: number) => new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10)

/**
 * [roadmapsKnown] are the frameworks whose roadmap was read (even with no actions); by default those that appear in
 * [actions], and none when [actions] is undefined (not readable or not loaded).
 */
export function frameworkCards(
  frameworks: readonly DashboardFramework[],
  actions: readonly Pick<FrameworkAction, 'dueOn' | 'status' | 'framework'>[] | undefined,
  today: string,
  roadmapsKnown?: readonly string[],
): FrameworkCard[] {
  const horizon = addDays(today, DUE_SOON_DAYS)
  const known = new Set(roadmapsKnown ?? (actions ?? []).flatMap((a) => (a.framework ? [a.framework] : [])))
  return frameworks.map((f) => {
    const dated = (actions ?? []).filter((a) => a.framework === f.framework && a.status !== 'done' && a.dueOn !== null)
    const isKnown = actions !== undefined && known.has(f.framework)
    return {
      framework: f.framework,
      label: frameworkLabel(f.framework),
      percent: f.coverage === null ? null : coveragePercent(f.coverage),
      coverageText: coverageText(f.coverage),
      gaps: f.openGaps,
      overdue: isKnown ? dated.filter((a) => a.dueOn! < today).length : null,
      dueSoon: isKnown ? dated.filter((a) => a.dueOn! >= today && a.dueOn! <= horizon).length : null,
      to: 'assessment/roadmap',
    }
  })
}
