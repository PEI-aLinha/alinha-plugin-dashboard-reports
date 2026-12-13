/**
 * "O que o aLinha faz sozinho": what the platform already did without anyone asking, from data this plugin keeps
 * (the dashboard summary's evidence and the score history). Nothing is invented: a source with no data says nothing,
 * and with no items the card hides the group. Reminders sent are not here: the notifications plugin does not expose
 * them to this one.
 */
import { formatDate } from '@alinha/plugin-sdk'
import { coverageText, frameworkLabel, providerLabel, todayIso, type DashboardEvidence } from '../compliance/compliance'
import type { FrameworkHistory } from '../trend/trend'

export interface AutomaticItem {
  id: string
  title: string
  detail: string
}

export interface AutomaticFacts {
  /** `yyyy-MM-dd` in Portugal. */
  today: string
  /** Null when not readable, loading or failed. */
  evidence: readonly Pick<DashboardEvidence, 'provider' | 'satisfied' | 'notSatisfied' | 'lastCollectedAt'>[] | null
  history: readonly Pick<FrameworkHistory, 'framework' | 'points'>[] | null
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** "hoje" or "a 08/12/2026", by the Portuguese calendar day of [isoDateTime]. */
function when(isoDateTime: string, today: string): string {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(isoDateTime) ? isoDateTime : todayIso(new Date(isoDateTime))
  return day === today ? 'hoje' : `a ${formatDate(day)}`
}

export function automaticItems({ today, evidence, history }: AutomaticFacts): AutomaticItem[] {
  const collected = (evidence ?? []).flatMap((e): AutomaticItem[] => {
    if (!e.lastCollectedAt) return []
    const total = e.satisfied + e.notSatisfied
    return [{
      id: `collected-${e.provider}`,
      title: `Verificámos o ${providerLabel(e.provider).toLocaleLowerCase('pt-PT')}`,
      detail: `${plural(total, 'verificação', 'verificações')}: ${plural(e.satisfied, 'passou', 'passaram')} e ${plural(e.notSatisfied, 'falhou', 'falharam')}. Última recolha ${when(e.lastCollectedAt, today)}.`,
    }]
  })
  const saved = (history ?? []).flatMap((h): AutomaticItem[] => {
    const last = h.points[h.points.length - 1]
    if (!last) return []
    return [{
      id: `score-${h.framework}`,
      title: `Guardámos a cobertura de ${frameworkLabel(h.framework)}`,
      detail: `Estado atualizado ${when(last.date, today)}: ${coverageText(last.coverage)}.`,
    }]
  })
  return [...collected, ...saved]
}
