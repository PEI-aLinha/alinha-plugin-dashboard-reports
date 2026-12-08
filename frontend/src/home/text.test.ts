import { describe, expect, it } from 'vitest'
import { endSentence } from './text'

describe('endSentence', () => {
  it('adds a full stop only when the text does not end in one', () => {
    expect(endSentence('O ponto de situação de Metalúrgica de Aveiro')).toBe('O ponto de situação de Metalúrgica de Aveiro.')
    expect(endSentence('O ponto de situação de Componentes Águeda, Lda.')).toBe('O ponto de situação de Componentes Águeda, Lda.')
    expect(endSentence('Já está?')).toBe('Já está?')
    expect(endSentence('Lda. ')).toBe('Lda.')
  })
})
