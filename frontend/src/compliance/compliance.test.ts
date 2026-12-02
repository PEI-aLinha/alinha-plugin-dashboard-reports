import { describe, expect, it } from 'vitest'
import { coverageText, frameworkLabel, isUnavailable, nextDeadlines, providerLabel, riskTitle, todayIso, type RoadmapAction } from './compliance'

const action = (id: string, dueOn: string | null, rank: number): RoadmapAction => ({ id, title: `Ação ${id}`, dueOn, rank })

describe('nextDeadlines', () => {
  const actions = [
    action('later', '2026-12-20', 1),
    action('none', null, 2),
    action('soon-b', '2026-12-10', 4),
    action('soon-a', '2026-12-10', 3),
    action('late', '2026-12-01', 5),
    action('far', '2027-02-01', 6),
  ]

  it('soonest first, equal dates in roadmap order, without the actions that have no deadline', () => {
    expect(nextDeadlines(actions, '2026-12-05').map((d) => d.action.id)).toEqual(['late', 'soon-a', 'soon-b'])
  })

  it('flags a deadline already past as overdue', () => {
    expect(nextDeadlines(actions, '2026-12-05').map((d) => d.overdue)).toEqual([true, false, false])
  })

  it('is empty when nothing has a deadline', () => {
    expect(nextDeadlines([action('none', null, 1)], '2026-12-05')).toEqual([])
  })
})

describe('labels', () => {
  it('shows coverage as a percentage and an unknown one as "—", never 0%', () => {
    expect(coverageText(2 / 3)).toBe('67%')
    expect(coverageText(0)).toBe('0%')
    expect(coverageText(null)).toBe('—')
  })

  it('never shows a provider by its id', () => {
    expect(providerLabel('code-repository')).toBe('Repositório de código')
    expect(providerLabel('acme-siem')).toBe('Outra integração')
  })

  it('names frameworks in plain words, and an unknown one by its id', () => {
    expect(frameworkLabel('nis2-qnrcs')).toBe('NIS2 (QNRCS)')
    expect(frameworkLabel('iso-27001')).toBe('iso-27001')
  })

  it("prefers the risk's plain sentence", () => {
    expect(riskTitle({ threat: 'Ransomware', plainLanguage: 'Um vírus pode parar a produção.' })).toBe('Um vírus pode parar a produção.')
    expect(riskTitle({ threat: 'Ransomware', plainLanguage: '  ' })).toBe('Ransomware')
  })

  it('reads the unavailable figures', () => {
    const dashboard = { frameworks: [], evidence: [], consultant: null, unavailable: ['coverage'] }
    expect(isUnavailable(dashboard, 'coverage')).toBe(true)
    expect(isUnavailable({ ...dashboard, unavailable: undefined }, 'coverage')).toBe(false)
  })

  it("gives today's date in the local time zone", () => {
    expect(todayIso(new Date(2026, 11, 3, 23, 30))).toBe('2026-12-03')
  })
})
