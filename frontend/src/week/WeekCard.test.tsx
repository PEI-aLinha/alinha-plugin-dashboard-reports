import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { PaneModeContext } from '@alinha/ui'
import { WeekCard } from './WeekCard'
import type { WeekAction } from './weekActions'

afterEach(cleanup)

const action = (over: Partial<WeekAction> = {}): WeekAction => ({
  id: 'a', title: 'Fazer 1 tarefa', why: 'Porque sim.', label: 'Abrir', to: '/tasks', owner: 'Ana Costa', dueOn: '2026-12-20', assignTo: '/team', ...over,
})
const show = (props: Partial<Parameters<typeof WeekCard>[0]>) =>
  render(<MemoryRouter><WeekCard actions={[]} {...props} /></MemoryRouter>)

describe('WeekCard', () => {
  it('always shows the owner and the due date of a pending item', () => {
    show({ actions: [action()] })
    const item = screen.getByText('Fazer 1 tarefa').closest('li')!
    expect(within(item).getByText('Ana Costa')).toBeTruthy()
    expect(within(item).getByText('20/12/2026')).toBeTruthy()
  })

  it('without owner says so and offers to assign; without a date says so', () => {
    show({ actions: [action({ owner: null, dueOn: null })] })
    const item = screen.getByText('Fazer 1 tarefa').closest('li')!
    expect(within(item).getByText('Sem responsável')).toBeTruthy()
    expect(within(item).getByText('Sem data')).toBeTruthy()
    expect(within(item).getByRole('link', { name: 'Atribuir' }).getAttribute('href')).toBe('/team')
  })

  it('splits what the platform does alone from what is left to the person', () => {
    show({ automatic: [{ id: 'x', title: 'Verificámos o site e domínio', detail: 'Última recolha hoje.' }], actions: [action()] })
    expect(screen.getByRole('heading', { name: 'O que o aLinha faz sozinho' })).toBeTruthy()
    expect(screen.getByText('Verificámos o site e domínio')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'O que falta a si' })).toBeTruthy()
  })

  it('hides the automatic group when there is nothing real to say', () => {
    show({ actions: [action()] })
    expect(screen.queryByRole('heading', { name: 'O que o aLinha faz sozinho' })).toBeNull()
  })

  it('says nothing is urgent when there is nothing pending, even with automatic work', () => {
    show({ automatic: [{ id: 'x', title: 'T', detail: 'D' }] })
    expect(screen.getByText('Nada urgente esta semana.')).toBeTruthy()
  })

  describe('beside the chat', () => {
    const inPane = (props: Partial<Parameters<typeof WeekCard>[0]>) =>
      render(<PaneModeContext.Provider value={true}><MemoryRouter><WeekCard actions={[]} {...props} /></MemoryRouter></PaneModeContext.Provider>)

    it('leaves out what the platform does alone and the long reason, keeping title, owner, date and the button', () => {
      inPane({ automatic: [{ id: 'x', title: 'Verificámos o site', detail: 'Última recolha hoje.' }], actions: [action()] })
      expect(screen.queryByText('Verificámos o site')).toBeNull()
      expect(screen.queryByText('Porque sim.')).toBeNull()
      const item = screen.getByText('Fazer 1 tarefa').closest('li')!
      expect(within(item).getByText('Ana Costa')).toBeTruthy()
      expect(within(item).getByText('20/12/2026')).toBeTruthy()
      expect(within(item).getByRole('link', { name: 'Abrir' })).toBeTruthy()
    })
  })
})
