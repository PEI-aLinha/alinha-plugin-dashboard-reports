import { describe, expect, it } from 'vitest'
import { REASON_LABEL, labelOf } from './labels'

describe('gap reason labels', () => {
  it('name every reason the contract sends, by its lower-case id (alinha#267)', () => {
    expect(Object.keys(REASON_LABEL).sort()).toEqual([
      'answered-no', 'answered-partial', 'answered-unknown', 'evidence-failed', 'weak-evidence',
    ])
    expect(labelOf(REASON_LABEL, 'answered-unknown')).toBe('Respondeu que não sabe')
  })
})
