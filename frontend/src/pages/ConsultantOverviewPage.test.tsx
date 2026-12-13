import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { PluginHostContext, type PluginHost } from '@alinha/plugin-sdk'
import { ConsultantOverviewPage } from './DashboardReportsPage'
import { CRITICAL_ASSETS_PATH, RISKS_PATH } from '../home/ConsultantNextSteps'
import { MONITORING_PATH, SURFACE_EVIDENCE_PATH } from '../home/useSurface'
import { CODE_EVIDENCE_PATH } from '../week/useWeekSources'

afterEach(cleanup)

const ACME = { id: 't-acme', slug: 'acme', name: 'Acme, Lda.' }
const SCOPE = { answers: {}, result: null, qualification: null, nis2: { classification: 'important', official: false, suggested: 'important' }, entityTypes: [] }
const LINK_STEP = 'Ligar os riscos altos a ações do roadmap'

const assessment = (status: string) => ({
  id: 'a1', framework: 'nis2-qnrcs', catalogueVersion: 1, status,
  progress: { answered: 10, total: 10 }, createdAt: '2026-11-20T10:00:00Z', updatedAt: '2026-11-25T10:00:00Z',
})

const risk = (id: string, level: string, actionIds: string[], assetId: string | null = null) => ({ id, level, actionIds, assetId })

const page = <T,>(items: T[]) => ({ items, page: 0, pageSize: 100, total: items.length })

function renderOverview(
  { status = 'submitted', criticalAssets = ['srv'], risks = [] as unknown[] }: { status?: string; criticalAssets?: string[]; risks?: unknown[] },
  can: PluginHost['can'] = () => true,
) {
  const api = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === '/assistant/conversations' && init?.method === 'POST') return { id: 'c1', messages: [] }
    if (path === '/assistant/conversations/c1/messages') {
      return { id: 'c1', messages: [{ role: 'assistant', text: 'Resposta da IA sobre o cliente.', sources: [], organizationSources: [], notAnswered: false, heldForReview: false, createdAt: '2026-12-14T10:00:00Z' }] }
    }
    if (path === '/organization/scope') return SCOPE
    if (path === '/assessment/assessments?page=0&pageSize=100') return page([assessment(status)])
    if (path === CRITICAL_ASSETS_PATH) return page(criticalAssets.map((id) => ({ id })))
    if (path === RISKS_PATH) return page(risks)
    if (path === SURFACE_EVIDENCE_PATH) return [{ check: 'spf', outcome: 'FAIL', informational: false }]
    if (path === CODE_EVIDENCE_PATH) return []
    if (path === MONITORING_PATH) return { domain: 'acme.pt', active: true, hosts: [], status: 'ACTIVE' }
    if (path === '/assessment/roadmaps') return []
    // The compliance dashboard of a validated client: not what these tests are about.
    throw new Error(`unexpected ${path}`)
  })
  const host: PluginHost = {
    tenantId: ACME.id,
    organization: ACME,
    organizations: [ACME],
    user: { id: 'c1', name: 'Marta Consultora', roles: ['consultant'] },
    can,
    api: api as PluginHost['api'],
    reauthenticate: async () => {},
  }
  const router = createMemoryRouter(
    [{ path: '/portfolio/acme/dashboard', element: <ConsultantOverviewPage /> }],
    { initialEntries: ['/portfolio/acme/dashboard'] },
  )
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PluginHostContext.Provider value={host}>
        <RouterProvider router={router} />
      </PluginHostContext.Provider>
    </QueryClientProvider>,
  )
  return api
}

const stepItem = async (label: string) => (await screen.findByText(label)).closest('li') as HTMLElement

describe('ConsultantOverviewPage: steps for the client (dashboard-reports#21)', () => {
  it('with a high risk without linked actions the step is open and its button opens the risk register', async () => {
    // The critical asset already has a risk, so linking is the current step and carries the button.
    renderOverview({ risks: [risk('r1', 'high', [], 'srv')] })

    const item = await stepItem(LINK_STEP)
    expect(item.getAttribute('aria-current')).toBe('step')
    expect(within(item).getByText('0 de 1 ligado')).toBeTruthy()
    expect(within(item).getByRole('link', { name: 'Abrir riscos' }).getAttribute('href')).toBe('/portfolio/acme/risks')
  })

  it('with every high risk linked the step shows as done', async () => {
    // The critical asset has no risk: that step stays current, so the linking step is not folded away.
    renderOverview({ risks: [risk('r1', 'high', ['x1']), risk('r2', 'medium', [])] })

    const item = await stepItem(LINK_STEP)
    expect(within(item).getByLabelText('Feito')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Registar risco' }).getAttribute('href')).toBe('/portfolio/acme/risks?new=1&asset=srv')
  })

  it('with no high risk the step stays open', async () => {
    renderOverview({ risks: [risk('r1', 'medium', [], 'srv')] })

    const item = await stepItem(LINK_STEP)
    expect(within(item).queryByLabelText('Feito')).toBeNull()
  })

  it('a consultant without risk:read on the client does not see the risk steps, and the register is not asked for', async () => {
    const api = renderOverview({}, (resource) => resource !== 'risk')

    expect(await screen.findByText('Rever e validar a avaliação')).toBeTruthy()
    expect(screen.queryByText(LINK_STEP)).toBeNull()
    expect(screen.queryByText('Registar riscos sobre os ativos críticos')).toBeNull()
    expect(api.mock.calls.map(([path]) => path)).not.toContain(RISKS_PATH)
  })

  it('before the client submits there are no steps, and the assets are not asked for', async () => {
    const api = renderOverview({ status: 'draft' })

    expect(await screen.findByText('10 de 10 perguntas respondidas')).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Passos para este cliente' })).toBeNull()
    const paths = api.mock.calls.map(([path]) => path)
    expect(paths).not.toContain(CRITICAL_ASSETS_PATH)
  })
})

const weekCard = async () => (await screen.findByRole('heading', { name: 'O que fazer esta semana' })).closest('section')!

describe('ConsultantOverviewPage: what to do this week', () => {
  it('validation first, then undecided high risks and failed checks, each linking to where it is done', async () => {
    renderOverview({ risks: [{ id: 'r1', level: 'high', status: 'open', actionIds: [], assetId: null }] })
    const week = await weekCard()
    expect(await within(week).findByText('Validar a avaliação submetida')).toBeTruthy()
    expect(within(week).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Validar', '/portfolio/acme/assessment/review'],
      ['Atribuir', '/portfolio/acme/risks'],
      ['Decidir', '/portfolio/acme/risks'],
      ['Atribuir', '/portfolio/acme/team'],
      ['Ver falhas', '/portfolio/acme/integrations/external-surface'],
    ])
  })

  it('offers no action the consultant may not take', async () => {
    renderOverview({}, (resource, action) => !(resource === 'assessment' && action === 'review') && resource !== 'external-surface')
    const week = await weekCard()
    expect(await within(week).findByText('Nada urgente esta semana.')).toBeTruthy()
  })
})

describe('ConsultantOverviewPage AI questions', () => {
  it('sends the question clicked to the assistant', async () => {
    const api = renderOverview({})

    fireEvent.click(await screen.findByRole('button', { name: 'O que trato primeiro?' }))

    expect(await screen.findByText('Resposta da IA sobre o cliente.')).toBeTruthy()
    const [, init] = api.mock.calls.find(([path]) => path === '/assistant/conversations/c1/messages')!
    expect(JSON.parse((init as RequestInit).body as string).text).toMatch(/O que devo tratar primeiro/)
  })

  it('does not offer it to someone who may not use the assistant', async () => {
    renderOverview({}, (resource) => resource !== 'conversation')

    await screen.findByText(LINK_STEP)
    expect(screen.queryByRole('button', { name: 'O que trato primeiro?' })).toBeNull()
  })
})
