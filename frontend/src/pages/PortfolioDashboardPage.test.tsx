import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, RouterProvider } from 'react-router'
import type { PortfolioClientSummaryDto } from '@alinha/api-client'
import { ApiError, PluginHostContext, type HostOrganization, type PluginHost } from '@alinha/plugin-sdk'
import { PortfolioDashboardPage } from './PortfolioDashboardPage'

afterEach(cleanup)

const ACME = { id: 't-acme', slug: 'acme', name: 'Acme, Lda.' }
const BETA = { id: 't-beta', slug: 'beta', name: 'Beta, S.A.' }
const GAMA = { id: 't-gama', slug: 'gama', name: 'Gama, Lda.' }

function summary(tenantId: string, overrides: Partial<PortfolioClientSummaryDto> = {}): PortfolioClientSummaryDto {
  return { tenantId, coverage: 0.62, openGaps: 4, pendingValidations: 0, overdueActions: 0, lastAssessedAt: '2026-11-10T10:00:00Z', ...overrides }
}

function renderPage(api: (path: string, init?: RequestInit) => Promise<unknown>, organizations: HostOrganization[] = [ACME, BETA, GAMA], can: PluginHost['can'] = () => true) {
  const spy = vi.fn(api)
  const host: PluginHost = {
    tenantId: null,
    organization: null,
    organizations,
    user: { id: 'u1', name: 'Marta Ferreira', roles: ['consultant'] },
    can,
    api: spy as PluginHost['api'],
    reauthenticate: async () => {},
  }
  const router = createMemoryRouter(
    [
      { path: '/portfolio/overview', element: <PortfolioDashboardPage /> },
      { path: '/portfolio/assistant/:id', element: <h1>Assistente da carteira</h1> },
      { path: '/portfolio/:org', element: <h1>Página do cliente</h1> },
    ],
    { initialEntries: ['/portfolio/overview'] },
  )
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PluginHostContext.Provider value={host}>
        <RouterProvider router={router} />
      </PluginHostContext.Provider>
    </QueryClientProvider>,
  )
  return { spy, router }
}

describe('PortfolioDashboardPage', () => {
  describe('AI across the portfolio', () => {
    const conversation = { id: 'c1', messages: [{ role: 'assistant', text: 'Acme, Lda.: 2 verificações falharam.', sources: [], organizationSources: [], notAnswered: false, heldForReview: false, createdAt: '2026-12-14T10:00:00Z' }] }
    const api = async (path: string, init?: RequestInit) => {
      if (path === '/assistant/portfolio/conversations' && init?.method === 'POST') return { id: 'c1', messages: [] }
      if (path === '/assistant/portfolio/conversations/c1/messages') return conversation
      return { items: [summary(ACME.id, { failedChecks: 2 })] }
    }

    it('asks the portfolio assistant, which names the client of each fact, and can go on in its chat', async () => {
      const { spy, router } = renderPage(api)

      fireEvent.click(await screen.findByRole('button', { name: 'O que rever primeiro, com IA' }, { timeout: 5000 }))

      expect(await screen.findByText(/Acme, Lda\.: 2 verificações falharam/)).toBeTruthy()
      expect(spy.mock.calls.some(([path]) => path === '/assistant/conversations')).toBe(false)
      fireEvent.click(screen.getByRole('button', { name: 'Continuar no chat' }))
      expect(router.state.location.pathname).toBe('/portfolio/assistant/c1')
    })

    it('is not offered to who may not use the assistant', async () => {
      renderPage(api, [ACME], (resource) => resource !== 'conversation')

      await screen.findByRole('heading', { name: 'Fila de trabalho' }, { timeout: 5000 })
      expect(screen.queryByRole('button', { name: 'O que rever primeiro, com IA' })).toBeNull()
    })
  })

  it('work queue: validations first, then failed checks and clients without results, each with its link', async () => {
    renderPage(async () => ({
      items: [summary(ACME.id, { failedChecks: 2 }), summary(BETA.id, { pendingValidations: 1 })],
    }))
    const queue = (await screen.findByRole('heading', { name: 'Fila de trabalho' }, { timeout: 5000 })).closest('section')!
    expect(within(queue).getAllByRole('listitem').map((li) => li.querySelector('p')!.textContent)).toEqual([
      'Beta, S.A.: Validar a avaliação',
      'Acme, Lda.: 2 verificações automáticas falharam',
      'Gama, Lda.: Ainda sem resultados',
    ])
    expect(within(queue).getByRole('link', { name: 'Validar' }).getAttribute('href')).toBe('/portfolio/beta/assessment/review')
    expect(within(queue).getByText('3 de 3 clientes precisam de si; 0 estão em ordem.')).toBeTruthy()
  })

  it('work queue: every item says who has it and by when, with a way to assign', async () => {
    renderPage(async () => ({ items: [summary(BETA.id, { pendingValidations: 1 })] }))
    const queue = (await screen.findByRole('heading', { name: 'Fila de trabalho' })).closest('section')!
    const first = within(queue).getAllByRole('listitem')[0]!
    expect(within(first).getByText('Sem responsável')).toBeTruthy()
    expect(within(first).getByText('Sem data')).toBeTruthy()
    expect(within(first).getByRole('link', { name: 'Atribuir' }).getAttribute('href')).toBe('/portfolio/beta/team')
  })

  it('work queue: filters by type', async () => {
    renderPage(async () => ({
      items: [summary(ACME.id, { failedChecks: 2 }), summary(BETA.id, { pendingValidations: 1 })],
    }))
    const queue = (await screen.findByRole('heading', { name: 'Fila de trabalho' })).closest('section')!
    fireEvent.click(within(queue).getByRole('button', { name: 'Validações (1)' }))
    expect(within(queue).getAllByRole('listitem')).toHaveLength(1)
    fireEvent.click(within(queue).getByRole('button', { name: 'Tudo (3)' }))
    expect(within(queue).getAllByRole('listitem')).toHaveLength(3)
  })

  it('lists every client, the ones needing attention first, with why', async () => {
    renderPage(async () => ({
      items: [summary(ACME.id, { coverage: 0.8 }), summary(BETA.id, { pendingValidations: 2, overdueActions: 1 })],
    }))

    const table = await screen.findByRole('table')
    const names = within(table).getAllByRole('link').map((a) => a.textContent)
    expect(names).toEqual(['Beta, S.A.', 'Gama, Lda.', 'Acme, Lda.'])
    expect(within(table).getByText('2 validações pendentes · 1 ação em atraso')).toBeTruthy()
    expect(within(table).getAllByText('Sem resultados')).toHaveLength(1)
    // A client without results may still be answering: the row sends the consultant to its overview, never says "no assessment".
    expect(within(table).getByText('Abra o cliente para ver em que passo está.')).toBeTruthy()
    expect(within(table).getByText(/80\s?%/)).toBeTruthy()
  })

  it('sums the portfolio in the cards', async () => {
    renderPage(async () => ({
      items: [summary(ACME.id, { pendingValidations: 1 }), summary(BETA.id, { pendingValidations: 2 })],
    }))
    await screen.findByRole('table')
    const card = (label: string) => screen.getByRole('group', { name: label })
    expect(within(card('Clientes')).getByText('3')).toBeTruthy()
    expect(within(card('Precisam de atenção')).getByText('2')).toBeTruthy()
    expect(within(card('Validações pendentes')).getByText('3')).toBeTruthy()
  })

  it('opens a client from the list', async () => {
    const { router } = renderPage(async () => ({ items: [] }))
    fireEvent.click(await screen.findByRole('link', { name: 'Acme, Lda.' }))
    expect(await screen.findByRole('heading', { name: 'Página do cliente' })).toBeTruthy()
    expect(router.state.location.pathname).toBe('/portfolio/acme')
  })

  it('calls the portfolio endpoint, which takes no tenant', async () => {
    const { spy } = renderPage(async () => ({ items: [] }))
    await screen.findByRole('table')
    expect(spy.mock.calls[0][0]).toBe('/dashboard-reports/portfolio')
  })

  it('explains an empty portfolio without calling the server', async () => {
    const { spy } = renderPage(async () => ({ items: [] }), [])
    expect(await screen.findByText('Ainda não tem clientes atribuídos')).toBeTruthy()
    expect(spy).not.toHaveBeenCalled()
  })

  it('still lists the clients while the figures do not exist yet', async () => {
    renderPage(async () => {
      throw new ApiError(404, '/dashboard-reports/portfolio')
    })
    expect(await screen.findByText(/ainda não estão disponíveis/)).toBeTruthy()
    const table = screen.getByRole('table')
    expect(within(table).getAllByRole('link').map((a) => a.textContent)).toEqual(['Acme, Lda.', 'Beta, S.A.', 'Gama, Lda.'])
    expect(within(table).getAllByText('Sem resultados')).toHaveLength(3)
    // Not known, so not "0": the cards say so (dashboard-reports#23).
    const card = (label: string) => screen.getByRole('group', { name: label })
    expect(within(card('Precisam de atenção')).getByText('—')).toBeTruthy()
    expect(within(card('Validações pendentes')).getByText('—')).toBeTruthy()
    expect(within(card('Clientes')).getByText('3')).toBeTruthy()
  })

  it('shows "—" for a figure the server cannot know yet, never 0', async () => {
    renderPage(async () => ({
      items: [summary(ACME.id, { coverage: null, openGaps: 0, unavailable: ['coverage', 'openGaps', 'overdueActions'] })],
    }))
    const table = await screen.findByRole('table')
    const acme = within(table).getByRole('link', { name: 'Acme, Lda.' }).closest('tr') as HTMLElement
    expect(within(acme).queryByText('0')).toBeNull()
    expect(within(acme).getAllByText('—').length).toBeGreaterThanOrEqual(2)
  })

  it('counts only the figures the server knows in the cards', async () => {
    renderPage(async () => ({
      items: [
        summary(ACME.id, { pendingValidations: 1, unavailable: ['overdueActions'] }),
        summary(BETA.id, { pendingValidations: 0, unavailable: ['pendingValidations', 'overdueActions'] }),
      ],
    }))
    await screen.findByRole('table')
    const card = (label: string) => screen.getByRole('group', { name: label })
    expect(within(card('Validações pendentes')).getByText('1')).toBeTruthy()
    expect(within(card('Precisam de atenção')).getByText('1')).toBeTruthy()
  })

  it('never says there is nothing pending, or counts attention, when no workflow count is known', async () => {
    renderPage(async () => ({ items: [summary(ACME.id, { unavailable: ['pendingValidations', 'overdueActions'] })] }))
    const table = await screen.findByRole('table')
    const acme = within(table).getByRole('link', { name: 'Acme, Lda.' }).closest('tr') as HTMLElement
    expect(within(acme).getByText('Avaliado')).toBeTruthy()
    expect(within(acme).queryByText('Sem pendentes')).toBeNull()
    const card = (label: string) => screen.getByRole('group', { name: label })
    expect(within(card('Precisam de atenção')).getByText('—')).toBeTruthy()
    expect(within(card('Validações pendentes')).getByText('—')).toBeTruthy()
  })

  it('shows each client as a card on small screens too', async () => {
    renderPage(async () => ({ items: [summary(ACME.id, { coverage: 0.8, openGaps: 4 })] }))
    await screen.findByRole('table')
    expect(screen.getByText(/Cobertura 80\s?% · 4 lacunas/)).toBeTruthy()
  })

  it('shows an error with a retry', async () => {
    let fail = true
    renderPage(async () => {
      if (fail) throw new ApiError(503, '/dashboard-reports/portfolio')
      return { items: [] }
    })
    expect(await screen.findByText('Não conseguimos carregar estes dados')).toBeTruthy()
    fail = false
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByRole('table')).toBeTruthy()
  })
})
