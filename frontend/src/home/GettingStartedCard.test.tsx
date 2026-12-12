import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { GettingStartedCard } from './GettingStartedCard'
import type { ClientStep } from './clientHome'

afterEach(cleanup)

const step = (id: string, over: Partial<ClientStep> = {}): ClientStep => ({
  id, label: `Passo ${id}`, duration: '5 min', state: 'not-started', done: false, action: { label: `Ir ${id}`, to: `x/${id}` }, ...over,
})
const show = (steps: ClientStep[]) => render(<MemoryRouter><GettingStartedCard steps={steps} /></MemoryRouter>)

describe('GettingStartedCard', () => {
  it('every step shows its duration, its state and its link', () => {
    show([
      step('a', { state: 'done', done: true }),
      step('b', { state: 'in-progress', duration: '60 min' }),
      step('c', { duration: '10 min' }),
    ])
    expect(screen.getByText('1 de 3 feitos')).toBeTruthy()
    const b = screen.getByText('Passo b').closest('li')!
    expect(within(b).getByText('60 min')).toBeTruthy()
    expect(within(b).getByText('Em curso')).toBeTruthy()
    expect(within(b).getByRole('link', { name: 'Ir b' }).getAttribute('href')).toBe('/x/b')
    const c = screen.getByText('Passo c').closest('li')!
    expect(within(c).getByText('Não iniciado')).toBeTruthy()
    expect(within(c).getByRole('link', { name: 'Ir c' })).toBeTruthy()
    const a = screen.getByText('Passo a').closest('li')!
    expect(within(a).getByText('Feito')).toBeTruthy()
    expect(within(a).queryByRole('link')).toBeNull()
  })

  it('a step with no action shows no link', () => {
    show([step('a', { action: undefined })])
    expect(screen.queryByRole('link')).toBeNull()
  })
})
