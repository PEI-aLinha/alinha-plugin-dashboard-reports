import { describe, expect, it } from 'vitest'
import { DUE_SOON_DAYS, frameworkCards } from './frameworkCards'

const TODAY = '2026-12-11'
const fw = (framework: string, over: object = {}) => ({
  framework, catalogueVersion: 1, assessmentId: 'a', engineVersion: null, coverage: 0.666, openGaps: 4, validatedAt: '2026-11-30T10:00:00Z', ...over,
})
const action = (framework: string | undefined, dueOn: string | null, status: 'todo' | 'in-progress' | 'done' = 'todo') => ({
  id: `${framework}-${dueOn}-${status}`, title: 't', dueOn, rank: 1, status, framework, frameworkTitle: 'T',
})

describe('frameworkCards', () => {
  it('shows the percentage rounded down and the gaps as measures still to meet', () => {
    expect(frameworkCards([fw('nis2-qnrcs')], undefined, TODAY)).toEqual([
      { framework: 'nis2-qnrcs', label: 'NIS2 (QNRCS)', percent: 66, coverageText: '66%', gaps: 4, total: null, compliant: null, overdue: null, dueSoon: null, to: 'assessment/roadmap' },
    ])
  })

  it('keeps an unknown figure unknown, never 0', () => {
    const [card] = frameworkCards([fw('nis2-qnrcs', { coverage: null, openGaps: null })], undefined, TODAY)
    expect(card).toMatchObject({ percent: null, coverageText: '—', gaps: null })
  })

  it('gives the number of controls in place out of the evaluated ones when the total is known', () => {
    const [card] = frameworkCards([fw('nis2-qnrcs', { coverage: 0.2941176470588235, evaluatedControls: 102 })], undefined, TODAY)
    expect(card).toMatchObject({ total: 102, compliant: 30 })
  })

  it('has no number of controls without a known total or coverage, and never treats 0 as a total', () => {
    expect(frameworkCards([fw('a', { evaluatedControls: null })], undefined, TODAY)[0]).toMatchObject({ total: null, compliant: null })
    expect(frameworkCards([fw('a', { evaluatedControls: 0 })], undefined, TODAY)[0]).toMatchObject({ total: null, compliant: null })
    expect(frameworkCards([fw('a', { coverage: null, evaluatedControls: 10 })], undefined, TODAY)[0]).toMatchObject({ total: 10, compliant: null })
  })

  it('counts late and due-soon actions of each framework, not done ones, when the roadmap is known', () => {
    const actions = [
      action('nis2-qnrcs', '2026-12-01'),
      action('nis2-qnrcs', '2026-11-01', 'done'),
      action('nis2-qnrcs', TODAY),
      action('nis2-qnrcs', '2026-12-25'),
      action('nis2-qnrcs', '2027-03-01'),
      action('nis2-qnrcs', null),
      action('soc-cmm', '2026-12-02'),
    ]
    const cards = frameworkCards([fw('nis2-qnrcs'), fw('soc-cmm')], actions, TODAY)
    expect(cards.map((c) => [c.framework, c.overdue, c.dueSoon])).toEqual([['nis2-qnrcs', 1, 2], ['soc-cmm', 1, 0]])
  })

  it('omits the deadlines of a framework whose roadmap is not in the data', () => {
    const cards = frameworkCards([fw('nis2-qnrcs'), fw('soc-cmm')], [action('nis2-qnrcs', '2026-12-01')], TODAY, ['nis2-qnrcs'])
    expect(cards.map((c) => [c.overdue, c.dueSoon])).toEqual([[1, 0], [null, null]])
  })

  it('has a window of 14 days', () => {
    expect(DUE_SOON_DAYS).toBe(14)
    const cards = frameworkCards([fw('x')], [action('x', '2026-12-25'), action('x', '2026-12-26')], TODAY, ['x'])
    expect(cards[0]!.dueSoon).toBe(1)
  })
})
