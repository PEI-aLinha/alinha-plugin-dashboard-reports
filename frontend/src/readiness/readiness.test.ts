import { describe, expect, it } from 'vitest'
import { percent, stepText } from './readiness'

describe('stepText', () => {
  it('says what to do, in the singular and the plural', () => {
    expect(stepText({ kind: 'FIX_FAILING_CHECKS', count: 1 })).toBe('Corrigir 1 verificação automática que falha.')
    expect(stepText({ kind: 'FIX_FAILING_CHECKS', count: 3 })).toBe('Corrigir 3 verificações automáticas que falham.')
    expect(stepText({ kind: 'CLOSE_OVERDUE_ACTIONS', count: 2 })).toBe('Fechar 2 ações em atraso do plano.')
    expect(stepText({ kind: 'CLOSE_GAPS', count: 1 })).toBe('Fechar 1 lacuna que ainda falta.')
    expect(stepText({ kind: 'CLOSE_GAPS', count: 4 })).toBe('Fechar 4 lacunas que ainda faltam.')
  })
  it('asks to finish the assessment when there is none validated', () => {
    expect(stepText({ kind: 'VALIDATE_ASSESSMENT', count: 1 })).toContain('validar a avaliação')
  })
})

describe('percent', () => {
  it('rounds the coverage and shows a dash when it is unknown, never 0%', () => {
    expect(percent(0.826)).toBe('83%')
    expect(percent(null)).toBe('—')
  })
})
