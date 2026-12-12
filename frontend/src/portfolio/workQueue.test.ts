import { describe, expect, it } from 'vitest'
import { ageInDays, buildWorkQueue, countByClient, countByType } from './workQueue'

const TODAY = '2026-12-11'
const org = (slug: string) => ({ id: `t-${slug}`, slug, name: slug.toUpperCase() })
const summary = (slug: string, over: object = {}) => ({
  tenantId: `t-${slug}`, coverage: 0.5, openGaps: 1, pendingValidations: 0, overdueActions: 0, failedChecks: 0,
  lastAssessedAt: '2026-12-10T10:00:00Z', lastActivityAt: '2026-12-10T10:00:00Z', ...over,
})
const queue = (orgs: string[], items: object[]) =>
  buildWorkQueue(orgs.map(org), items as Parameters<typeof buildWorkQueue>[1], TODAY)

describe('ageInDays', () => {
  it('counts whole days, never negative, null without a date', () => {
    expect(ageInDays('2026-12-01T23:00:00Z', TODAY)).toBe(10)
    expect(ageInDays('2027-01-01T00:00:00Z', TODAY)).toBe(0)
    expect(ageInDays(null, TODAY)).toBeNull()
  })
})

describe('buildWorkQueue', () => {
  it('orders by type first: validation, overdue, score drop, failed checks, no results, inactive', () => {
    const q = queue(['a', 'b', 'c', 'd', 'e', 'f'], [
      summary('a', { lastActivityAt: '2026-11-01T00:00:00Z' }),
      summary('b', { failedChecks: 2 }),
      summary('c', { scoreDeltaPoints: -5 }),
      summary('d', { overdueActions: 3 }),
      summary('e', { pendingValidations: 1 }),
    ])
    expect(q.map((i) => [i.type, i.client])).toEqual([
      ['validation', 'E'], ['overdue', 'D'], ['score-drop', 'C'], ['failed-checks', 'B'], ['no-results', 'F'], ['inactive', 'A'],
    ])
  })

  it('within a type the oldest comes first, then the client name', () => {
    const q = queue(['a', 'b', 'c'], [
      summary('a', { pendingValidations: 1, lastAssessedAt: '2026-12-09T00:00:00Z' }),
      summary('b', { pendingValidations: 1, lastAssessedAt: '2026-12-01T00:00:00Z' }),
      summary('c', { pendingValidations: 1, lastAssessedAt: '2026-12-09T00:00:00Z' }),
    ])
    expect(q.map((i) => [i.client, i.ageDays])).toEqual([['B', 10], ['A', 2], ['C', 2]])
  })

  it('the same data in another order gives the same queue', () => {
    const items = [summary('a', { pendingValidations: 1 }), summary('b', { pendingValidations: 1 })]
    expect(queue(['a', 'b'], items)).toEqual(queue(['b', 'a'], [...items].reverse()))
  })

  it('links each item to the right page of the client', () => {
    const [item] = queue(['a'], [summary('a', { pendingValidations: 1 })])
    expect(item!.to).toBe('/portfolio/a/assessment/review')
  })

  it('gives a late-actions item the owner and the date of the most urgent action, and no other type', () => {
    const q = queue(['a'], [summary('a', { pendingValidations: 1, overdueActions: 2, nextDueOn: '2026-11-30', ownerName: 'Rita Costa' })])
    expect(q.map((i) => [i.type, i.owner, i.dueOn])).toEqual([
      ['validation', null, null],
      ['overdue', 'Rita Costa', '2026-11-30'],
    ])
  })

  it('leaves the owner and the date empty when the summary has none, as before', () => {
    const q = queue(['a'], [summary('a', { overdueActions: 2, nextDueOn: null, ownerName: null })])
    expect(q.map((i) => [i.owner, i.dueOn])).toEqual([[null, null]])
  })

  it('has no owner and no date when the summary says none, and says where to assign', () => {
    const q = queue(['a'], [summary('a', { pendingValidations: 1, overdueActions: 2 })])
    expect(q.map((i) => [i.type, i.owner, i.dueOn, i.assignTo])).toEqual([
      ['validation', null, null, '/portfolio/a/team'],
      ['overdue', null, null, '/portfolio/a/assessment/roadmap'],
    ])
  })

  it('never reports a figure the server says it cannot know', () => {
    expect(queue(['a'], [summary('a', { overdueActions: 3, unavailable: ['overdueActions'] })])).toEqual([])
  })

  it('a small fall or a recently active client is not on the list', () => {
    expect(queue(['a'], [summary('a', { scoreDeltaPoints: -2, lastActivityAt: '2026-12-01T00:00:00Z' })])).toEqual([])
  })

  it('failed checks are not also "no results" for a client that was never evaluated', () => {
    const q = queue(['a'], [summary('a', { coverage: null, failedChecks: 1, lastAssessedAt: null, lastActivityAt: null })])
    expect(q.map((i) => i.type)).toEqual(['failed-checks'])
  })

  it('counts per type and per client', () => {
    const q = queue(['a', 'b'], [summary('a', { pendingValidations: 1, failedChecks: 1 }), summary('b')])
    expect(countByType(q)).toMatchObject({ validation: 1, 'failed-checks': 1, overdue: 0 })
    expect(countByClient(q).get('t-a')).toBe(2)
    expect(countByClient(q).get('t-b')).toBeUndefined()
  })
})
