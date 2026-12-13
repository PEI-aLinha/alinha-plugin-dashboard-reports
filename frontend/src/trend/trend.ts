/**
 * The score trend (dashboard-reports#12): wording and the sparkline's geometry over what `getScoreHistory` answers.
 * The figures are the Compliance Engine's, copied by the server: nothing is computed here but the drawing.
 */
import type { ScoreHistoryDto } from '@alinha/api-client'
import { frameworkLabel } from '../compliance/compliance'

export type FrameworkHistory = ScoreHistoryDto['items'][number]
export type ScoreTrendDto = NonNullable<FrameworkHistory['trend']>

export const SCORE_HISTORY_PATH = '/dashboard-reports/score-history'

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** "subiu 6 pontos em 30 dias"; a flat trend is "manteve-se em 30 dias", never "0 pontos". */
export function trendSentence(trend: ScoreTrendDto): string {
  const points = Math.abs(trend.deltaPoints)
  const days = plural(trend.days, 'dia', 'dias')
  if (trend.deltaPoints > 0) return `subiu ${plural(points, 'ponto', 'pontos')} em ${days}`
  if (trend.deltaPoints < 0) return `desceu ${plural(points, 'ponto', 'pontos')} em ${days}`
  return `manteve-se em ${days}`
}

/** What a framework's row says: the sentence, or why there is none yet. */
export function trendSummary(history: FrameworkHistory): string {
  return history.trend ? `${trendSentence(history.trend)}.` : 'ainda não há histórico suficiente para mostrar a evolução.'
}

export const trendText = (history: FrameworkHistory): string => `${frameworkLabel(history.framework)}: ${trendSummary(history)}`

export interface Sparkline {
  /** SVG `points` attribute. */
  points: string
  last: { x: number; y: number }
}

/**
 * The polyline of a framework's coverage over its dates, scaled to the box (y grows downwards). Null with fewer than
 * two points: one point is a dot, not a line. Dates are placed by their real distance, so a gap shows as a gap.
 */
export function sparkline(points: FrameworkHistory['points'], width: number, height: number, pad = 3): Sparkline | null {
  if (points.length < 2) return null
  const times = points.map((p) => Date.parse(p.date))
  const first = times[0]!
  const span = (times[times.length - 1]! - first) || 1
  const values = points.map((p) => p.coverage)
  const lo = Math.min(...values)
  const range = (Math.max(...values) - lo) || 1
  const xy = points.map((_, i) => ({
    x: pad + ((times[i]! - first) / span) * (width - 2 * pad),
    y: height - pad - ((values[i]! - lo) / range) * (height - 2 * pad),
  }))
  return { points: xy.map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' '), last: xy[xy.length - 1]! }
}
