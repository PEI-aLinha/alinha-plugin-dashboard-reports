import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { ApiError, PluginHostContext, TENANT_OVERRIDE, type HostOrganization, type PluginHost } from '@alinha/plugin-sdk'
import { ReviewQueuePage } from './ReviewQueuePage'
import { PRE_REVIEW_QUESTION } from './reviewQueue'

afterEach(cleanup)

const org = (n: number): HostOrganization => ({ id: `t-${n}`, slug: `c${n}`, name: `Cliente ${String(n).padStart(2, '0')}` })
const tenantOf = (init?: RequestInit) => (init as unknown as Record<symbol, string> | undefined)?.[TENANT_OVERRIDE]

const pending = (tenantId: string, n = 1) => ({ tenantId, coverage: 0.5, openGaps: 1, pendingValidations: n, overdueActions: 0, lastAssessedAt: null })
const assessments = (tenantId: string, day: number) => ({
  items: [{ id: `a-${tenantId}`, framework: 'nis2-qnrcs', catalogueVersion: 1, status: 'evaluated', progress: { answered: 2, total: 2 }, createdAt: '2026-11-01T10:00:00Z', updatedAt: `2026-12-${String(day).padStart(2, '0')}T10:00:00Z` }],
})
const detail = {
  controls: [{ id: 'c1', questions: [
    { id: 'q1', answer: 'unknown', verification: null },
    { id: 'q2', answer: 'yes', verification: { status: 'verified', conflict: false, evidence: [{ provider: 'p' }] } },
  ] }],
}

function renderPage(api: (path: string, init?: RequestInit) => Promise<unknown>, organizations: HostOrganization[], can: PluginHost['can'] = () => true) {
  const spy = vi.fn(api)
  const host = { tenantId: null, organization: null, organizations, user: null, can, api: spy as PluginHost['api'], reauthenticate: async () => {} } as PluginHost
  const router = createMemoryRouter([{ path: '/portfolio/review', element: <ReviewQueuePage /> }], { initialEntries: ['/portfolio/review'] })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PluginHostContext.Provider value={host}><RouterProvider router={router} /></PluginHostContext.Provider>
    </QueryClientProvider>,
  )
  return spy
}

/** Every client has a pending validation; the older the lower the number. */
function backend(count: number, over: Record<string, unknown> = {}) {
  return async (path: string, init?: RequestInit) => {
    if (path in over) return over[path]
    if (path === '/dashboard-reports/portfolio') return { items: Array.from({ length: count }, (_, i) => pending(`t-${i + 1}`)) }
    const tenant = tenantOf(init)
    if (path === '/assessment/assessments') return assessments(tenant!, 20 - Number(tenant!.slice(2)))
    if (path.startsWith('/assessment/assessments/')) return detail
    return { id: 'c1', messages: [] }
  }
}

describe('ReviewQueuePage', () => {
  it('lists the waiting assessments oldest first with their counts and a link to the client review', async () => {
    renderPage(backend(3), [org(1), org(2), org(3)])

    const rows = await screen.findAllByRole('listitem')
    expect(rows.map((r) => within(r).getByText(/Cliente \d\d/).textContent)).toEqual(['Cliente 03', 'Cliente 02', 'Cliente 01'])
    await waitFor(() => expect(within(rows[0]).getByText(/Respostas «Não sei»/).textContent).toBe('Respostas «Não sei»: 1 · Perguntas sem evidência: 1'))
    expect(within(rows[0]).getByText(/NIS2 \(QNRCS\)/)).toBeTruthy()
    expect(within(rows[0]).getByRole('link', { name: 'Rever' }).getAttribute('href')).toBe('/portfolio/c3/assessment/review')
  })

  it('reads only the clients with a pending validation, each with its own tenant', async () => {
    const spy = renderPage(async (path, init) => (path === '/dashboard-reports/portfolio' ? { items: [pending('t-1'), pending('t-2', 0)] } : backend(2)(path, init)), [org(1), org(2), org(3)])

    await screen.findByText('Cliente 01')
    const calls = spy.mock.calls.filter(([p]) => p.startsWith('/assessment'))
    expect(new Set(calls.map(([, init]) => tenantOf(init)))).toEqual(new Set(['t-1']))
  })

  it('pages the list and reads the detail only of the rows on the page', async () => {
    const spy = renderPage(backend(12), Array.from({ length: 12 }, (_, i) => org(i + 1)))

    await screen.findByText('Cliente 12')
    expect(screen.getAllByRole('listitem')).toHaveLength(10)
    expect(spy.mock.calls.filter(([p]) => p.startsWith('/assessment/assessments/'))).toHaveLength(10)
  })

  it('asks the pre-review in that client conversation, not the portfolio assistant', async () => {
    const reply = { id: 'c1', messages: [{ role: 'assistant', text: 'Duas respostas por confirmar.', sources: [], organizationSources: [], notAnswered: false, heldForReview: false, createdAt: '2026-12-12T10:00:00Z' }] }
    const spy = renderPage(backend(1, {}), [org(1)])
    spy.mockImplementation(async (path, init) => {
      if (path === '/assistant/conversations' && init?.method === 'POST') return { id: 'c1', messages: [] }
      if (path === '/assistant/conversations/c1/messages') return reply
      return backend(1)(path, init)
    })

    fireEvent.click(await screen.findByRole('button', { name: 'Pré-revisão com IA' }))

    expect(await screen.findByText('Duas respostas por confirmar.')).toBeTruthy()
    const assistant = spy.mock.calls.filter(([p]) => p.startsWith('/assistant'))
    expect(assistant.map(([p]) => p)).toEqual(['/assistant/conversations', '/assistant/conversations/c1/messages'])
    expect(assistant.map(([, init]) => tenantOf(init))).toEqual(['t-1', 't-1'])
    expect(JSON.parse(String(assistant[1][1]?.body))).toEqual({ text: PRE_REVIEW_QUESTION })
  })

  it('hides the AI without the permission to use the assistant', async () => {
    renderPage(backend(1), [org(1)], (resource) => resource !== 'conversation')

    await screen.findByText('Cliente 01')
    expect(screen.queryByRole('button', { name: 'Pré-revisão com IA' })).toBeNull()
  })

  it('says so when nothing waits', async () => {
    renderPage(async (path) => (path === '/dashboard-reports/portfolio' ? { items: [pending('t-1', 0)] } : {}), [org(1)])

    expect(await screen.findByText('Nada à espera de revisão')).toBeTruthy()
  })

  it('names a client it could not read and still lists the others', async () => {
    renderPage(async (path, init) => {
      if (path === '/assessment/assessments' && tenantOf(init) === 't-2') throw new ApiError(500, path)
      return backend(2)(path, init)
    }, [org(1), org(2)])

    expect(await screen.findByText(/Não foi possível ler as avaliações de Cliente 02/)).toBeTruthy()
    expect(screen.getByText('Cliente 01')).toBeTruthy()
  })

  it('shows the empty state without clients and the error when the summary fails', async () => {
    renderPage(backend(0), [])
    expect(await screen.findByText('Ainda não tem clientes atribuídos')).toBeTruthy()
    cleanup()

    renderPage(async () => { throw new ApiError(500, '/dashboard-reports/portfolio') }, [org(1)])
    expect(await screen.findByRole('alert')).toBeTruthy()
  })
})
