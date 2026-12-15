import { describe, expect, it } from 'vitest'
import { ACTION_STATUS_LABEL, REASON_LABEL, labelOf } from './labels'

describe('gap reason labels', () => {
  it('name every reason the contract sends, by its lower-case id (alinha#267)', () => {
    expect(Object.keys(REASON_LABEL).sort()).toEqual([
      'answered-no', 'answered-partial', 'answered-unknown', 'evidence-failed', 'weak-evidence',
    ])
    expect(labelOf(REASON_LABEL, 'answered-unknown')).toBe('Respondeu que não sabe')
  })
})

describe('action status labels', () => {
  it('name every status of a roadmap action, and show an unknown one as it comes', () => {
    expect(labelOf(ACTION_STATUS_LABEL, 'todo')).toBe('Por fazer')
    expect(labelOf(ACTION_STATUS_LABEL, 'in-progress')).toBe('Em curso')
    expect(labelOf(ACTION_STATUS_LABEL, 'done')).toBe('Concluída')
    expect(labelOf(ACTION_STATUS_LABEL, 'other')).toBe('other')
  })
})
