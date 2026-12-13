import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { PluginHostContext, type PluginHost } from '@alinha/plugin-sdk'
import { CalendarPage } from './CalendarPage'
import { roadmapPath, ROADMAPS_PATH, SUMMARY_PATH } from '../compliance/compliance'
import { TASKS_PATH } from '../home/useClientHomeData'

afterEach(cleanup)

const SUMMARY = { frameworks: [{ framework: 'nis2-qnrcs', catalogueVersion: 1, assessmentId: 'a1', engineVersion: 'e', coverage: 0.5, openGaps: 3, validatedAt: '2026-01-05T10:00:00Z' }], evidence: [], consultant: null }
const action = (id: string, dueOn: string | null, status = 'open') => ({ id, title: `Ação ${id}`, dueOn, rank: 1, status, assigneeId: null })
const task = (id: string, dueDate: string | null) => ({ id, title: `Tarefa ${id}`, dueDate, status: 'open', typeLabel: 'Pergunta da avaliação' })

function renderCalendar(routes: Record<string, unknown>, can: PluginHost['can'] = () => true, view: 'calendar' | 'list' = 'list') {
  const api = vi.fn(async (path: string, init?: { method?: string }) => {
    if (path in routes) return routes[path]
    if (path === '/assistant/conversations' && init?.method === 'POST') return { id: 'c1', messages: [] }
    if (path === '/assistant/conversations/c1/messages') return { id: 'c1', messages: [{ role: 'assistant', text: 'Comece pela **ação A**.', sources: [], organizationSources: [], notAnswered: false, heldForReview: false, createdAt: '2026-12-14T10:00:00Z' }] }
    if (path === '/assistant/conversations/c1') return undefined
    throw new Error(`unexpected ${path}`)
  })
  const host = { tenantId: 't', organization: { id: 't', slug: 'acme', name: 'Acme' }, organizations: [], user: { id: 'u', name: 'Rui', roles: ['responsible'] }, can, api: api as PluginHost['api'], reauthenticate: async () => {} } as PluginHost
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PluginHostContext.Provider value={host}><MemoryRouter><CalendarPage initialView={view} /></MemoryRouter></PluginHostContext.Provider>
    </QueryClientProvider>,
  )
  return api
}

const ROUTES = {
  [SUMMARY_PATH]: SUMMARY,
  [ROADMAPS_PATH]: [{ framework: 'nis2-qnrcs', frameworkTitle: 'NIS2 (QNRCS)', validated: true }],
  [roadmapPath('nis2-qnrcs')]: { actions: [action('A', '2099-03-01'), action('B', null), action('C', '2099-03-01', 'done')] },
  [TASKS_PATH]: [task('1', '2099-02-10'), task('2', null)],
}

describe('CalendarPage', () => {
  it('groups dated work by month: tasks, actions and the renewal of the assessment', async () => {
    renderCalendar(ROUTES)

    const march = await screen.findByRole('region', { name: /março de 2099/i })
    expect(within(march).getByText('Ação A')).toBeTruthy()
    const february = screen.getByRole('region', { name: /fevereiro de 2099/i })
    expect(within(february).getByText('Tarefa 1')).toBeTruthy()
    expect(screen.getByText(/Refazer a avaliação/)).toBeTruthy()
  })

  it('leaves out what is done and what has no date', async () => {
    renderCalendar(ROUTES)

    await screen.findByText('Ação A')
    expect(screen.queryByText('Ação B')).toBeNull()
    expect(screen.queryByText('Ação C')).toBeNull()
    expect(screen.queryByText('Tarefa 2')).toBeNull()
  })

  it('says so when nothing has a date', async () => {
    renderCalendar({ [SUMMARY_PATH]: { ...SUMMARY, frameworks: [] }, [ROADMAPS_PATH]: [], [TASKS_PATH]: [] })

    expect(await screen.findByText('Nada com data por agora')).toBeTruthy()
  })

  it('pages a long calendar, fifteen dates at a time', async () => {
    const many = Array.from({ length: 20 }, (_, i) => action(`N${String(i).padStart(2, '0')}`, `2099-04-${String(i + 1).padStart(2, '0')}`))
    renderCalendar({ ...ROUTES, [roadmapPath('nis2-qnrcs')]: { actions: many }, [TASKS_PATH]: [] })

    await screen.findByText('Ação N00')
    expect(screen.queryByText('Ação N19')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Página seguinte' }))
    expect(screen.getByText('Ação N19')).toBeTruthy()
  })

  it('asks the assistant what to do first only on click, and not without permission', async () => {
    const api = renderCalendar(ROUTES)
    await screen.findByText('Ação A')
    expect(api.mock.calls.some(([p]) => String(p).startsWith('/assistant/'))).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'O que tratar primeiro, com IA' }))
    await waitFor(() => expect(screen.getByText(/ação A/)).toBeTruthy())

    cleanup()
    renderCalendar(ROUTES, (resource) => resource !== 'conversation')
    await screen.findByText('Ação A')
    expect(screen.queryByRole('button', { name: 'O que tratar primeiro, com IA' })).toBeNull()
  })

  it('gathers what is late under one heading, with the count, and says how long ago the date passed', async () => {
    renderCalendar({ ...ROUTES, [roadmapPath('nis2-qnrcs')]: { actions: [action('L1', '2000-01-10'), action('L2', '2000-01-12'), action('A', '2099-03-01')] }, [TASKS_PATH]: [] })

    const late = await screen.findByRole('region', { name: /Em atraso/ })
    expect(within(late).getByRole('heading', { name: /Em atraso \(2\)/ })).toBeTruthy()
    expect(within(late).getByText('Ação L1')).toBeTruthy()
    expect(within(late).getAllByText(/^há \d+ dias$/)).toHaveLength(2)
    expect(within(late).queryByText('Em atraso', { selector: 'span' })).toBeNull()
    expect(screen.queryByRole('region', { name: /janeiro de 2000/i })).toBeNull()
  })

  it('opens on a month grid with the work on its day, and the list is one click away', async () => {
    renderCalendar({ ...ROUTES, [TASKS_PATH]: [task('1', `${new Date().toISOString().slice(0, 7)}-01`)] }, () => true, 'calendar')

    const grid = await screen.findByRole('grid')
    expect(within(grid).getByText('Tarefa 1')).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'Calendário' }).getAttribute('aria-checked')).toBe('true')

    fireEvent.click(screen.getByRole('radio', { name: 'Lista' }))
    expect(screen.queryByRole('grid')).toBeNull()
    expect(screen.getByText('Tarefa 1')).toBeTruthy()
  })
})
