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
    expect(coverageText(2 / 3)).toBe('66%')
    expect(coverageText(0)).toBe('0%')
    expect(coverageText(null)).toBe('—')
  })

  it("rounds down, so it never shows more than the engine computed, and only the engine's 1 is 100%", () => {
    expect(coveragePercent(0.996)).toBe(99)
    expect(coverageText(0.996)).toBe('99%')
    expect(coverageText(1)).toBe('100%')
  })

  it('keeps whole percentages whole despite binary float error', () => {
    expect(coveragePercent(0.29)).toBe(29)
    expect(coveragePercent(0.57)).toBe(57)
  })

  it('never shows a provider by its id', () => {
    expect(providerLabel('code-repository')).toBe('Repositório de código')
    expect(providerLabel('acme-siem')).toBe('Outra integração')
  })

  it('names frameworks in plain words, never by an unknown id', () => {
    expect(frameworkLabel('nis2-qnrcs')).toBe('NIS2 (QNRCS)')
    expect(frameworkLabel('iso-27001')).toBe('Outro referencial')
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

describe('deadlines of actions already done (roadmap action status)', () => {
  it('are neither overdue nor upcoming', () => {
    const action = (id: string, dueOn: string, status: 'todo' | 'in-progress' | 'done') => ({ id, title: id, rank: 1, dueOn, status })
    const result = deadlines([
      action('late-done', '2026-11-01', 'done'),
      action('late', '2026-11-02', 'todo'),
      action('next-done', '2026-12-20', 'done'),
      action('next', '2026-12-21', 'in-progress'),
    ], '2026-12-11')
    expect(result.overdue.map((a) => a.id)).toEqual(['late'])
    expect(result.upcoming.map((a) => a.id)).toEqual(['next'])
  })
})
