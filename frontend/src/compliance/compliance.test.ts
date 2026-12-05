import { describe, expect, it } from 'vitest'
import { coveragePercent, coverageText, deadlines, frameworkLabel, providerLabel, riskTitle, todayIso, type RoadmapAction } from './compliance'

const action = (id: string, dueOn: string | null, rank: number): RoadmapAction => ({ id, title: `Ação ${id}`, dueOn, rank })

describe('deadlines', () => {
  const actions = [
    action('later', '2026-12-20', 1),
    action('none', null, 2),
    action('soon-b', '2026-12-10', 4),
    action('soon-a', '2026-12-10', 3),
    action('late', '2026-12-01', 5),
    action('far', '2027-02-01', 6),
  ]
  const ids = (list: RoadmapAction[]) => list.map((a) => a.id)

  it('upcoming soonest first, equal dates in roadmap order, without the actions that have no deadline', () => {
    expect(ids(deadlines(actions, '2026-12-05').upcoming)).toEqual(['soon-a', 'soon-b', 'later'])
  })

  it('keeps the overdue ones apart', () => {
    expect(ids(deadlines(actions, '2026-12-05').overdue)).toEqual(['late'])
  })

  it('more overdue actions than slots never hide the next deadline', () => {
    const missed = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04'].map((d, i) => action(`missed-${i}`, d, i))
    const result = deadlines([...missed, action('tomorrow', '2026-12-06', 9)], '2026-12-05')
    expect(result.overdue).toHaveLength(4)
    expect(ids(result.upcoming)).toEqual(['tomorrow'])
  })

  it('a deadline today is upcoming, not overdue', () => {
    expect(ids(deadlines([action('today', '2026-12-05', 1)], '2026-12-05').upcoming)).toEqual(['today'])
  })

  it('is empty when nothing has a deadline', () => {
    expect(deadlines([action('none', null, 1)], '2026-12-05')).toEqual({ overdue: [], upcoming: [] })
  })
})

describe('labels', () => {
  it('shows coverage as a percentage and an unknown one as "—", never 0%', () => {
    expect(coverageText(2 / 3)).toBe('67%')
    expect(coverageText(0)).toBe('0%')
    expect(coverageText(null)).toBe('—')
  })

  it('never shows 100% while something is still missing', () => {
    expect(coveragePercent(0.996)).toBe(99)
    expect(coverageText(0.996)).toBe('99%')
    expect(coverageText(1)).toBe('100%')
  })

  it('never shows 100% next to open gaps, even when the engine reports full coverage', () => {
    expect(coveragePercent(1, 2)).toBe(99)
    expect(coverageText(1, 2)).toBe('99%')
    expect(coverageText(1, 0)).toBe('100%')
    expect(coverageText(1, null)).toBe('100%')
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

  it("gives today's date in Lisbon, whatever the browser's time zone", () => {
    expect(todayIso(new Date('2026-12-03T23:30:00Z'))).toBe('2026-12-03')
    expect(todayIso(new Date('2026-07-03T23:30:00Z'))).toBe('2026-07-04') // summer time, UTC+1
    expect(todayIso(new Date('2026-12-04T01:00:00+05:00'))).toBe('2026-12-03')
  })
})
