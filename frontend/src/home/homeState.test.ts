import { describe, expect, it } from 'vitest'
import { homeState, latestAssessment, type AssessmentItem, type ScopeSummary } from './homeState'

const scoped: ScopeSummary = { answered: true, nis2: { classification: 'important', official: false } }
const unscoped: ScopeSummary = { answered: false, nis2: null }

const assessment = (overrides: Partial<AssessmentItem> = {}): AssessmentItem => ({
  id: 'a1',
  framework: 'nis2-qnrcs',
  status: 'draft',
  progress: { answered: 3, total: 10 },
  updatedAt: '2026-11-20T10:00:00Z',
  ...overrides,
})

describe('homeState', () => {
  it('asks for the scope first, whatever the assessments say', () => {
    expect(homeState(unscoped, [assessment()]).kind).toBe('scope')
  })

  it('with the scope answered and no assessment, starts one', () => {
    expect(homeState(scoped, []).kind).toBe('start')
  })

  it('a draft is in progress, with its progress', () => {
    const state = homeState(scoped, [assessment()])
    expect(state).toMatchObject({ kind: 'in-progress', assessmentId: 'a1', progress: { answered: 3, total: 10 } })
  })

  it('submitted and evaluated both wait for the consultant', () => {
    expect(homeState(scoped, [assessment({ status: 'submitted' })]).kind).toBe('waiting')
    expect(homeState(scoped, [assessment({ status: 'evaluated' })]).kind).toBe('waiting')
  })

  it('a validated assessment is validated', () => {
    expect(homeState(scoped, [assessment({ status: 'validated' })]).kind).toBe('validated')
  })
})

describe('latestAssessment', () => {
  it('is the most recently changed one, or none', () => {
    const older = assessment({ id: 'old', status: 'validated', updatedAt: '2026-10-01T10:00:00Z' })
    const newer = assessment({ id: 'new', updatedAt: '2026-11-25T10:00:00Z' })
    expect(latestAssessment([older, newer])?.id).toBe('new')
    expect(latestAssessment([])).toBeNull()
  })

  it('compares instants, not text', () => {
    const wholeSecond = assessment({ id: 'whole', updatedAt: '2026-11-25T10:00:00Z' })
    const halfSecondLater = assessment({ id: 'later', updatedAt: '2026-11-25T10:00:00.500Z' })
    const earlierWithOffset = assessment({ id: 'offset', updatedAt: '2026-11-25T10:30:00+01:00' })
    expect(latestAssessment([earlierWithOffset, wholeSecond, halfSecondLater])?.id).toBe('later')
  })
})
