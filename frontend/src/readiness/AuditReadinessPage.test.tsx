import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { PluginHostContext, type PluginHost } from '@alinha/plugin-sdk'
import { PaneModeContext } from '@alinha/ui'
import { AuditReadinessPage } from './AuditReadinessPage'
import { READINESS_PATH, type AuditReadiness } from './readiness'

afterEach(cleanup)

const READINESS: AuditReadiness = {
  frameworks: [{ framework: 'nis2-qnrcs', assessmentId: 'a1', coverage: 0.62, openGaps: 7, evaluatedControls: 102, status: 'IN_PROGRESS' }],
  system: { checksPassing: 9, checksFailing: 2 },
  team: { openGaps: 7, overdueActions: 3, nextDueOn: '2026-12-20' },
  steps: [{ kind: 'FIX_FAILING_CHECKS', count: 2 }, { kind: 'CLOSE_OVERDUE_ACTIONS', count: 3 }, { kind: 'CLOSE_GAPS', count: 7 }],
}

function renderPage(readiness: AuditReadiness | Error, can: PluginHost['can'] = () => true, pane = false) {
  const api = vi.fn(async (path: string, init?: { method?: string; body?: string }) => {
    if (path === READINESS_PATH) {
      if (readiness instanceof Error) throw readiness
      return readiness
    }
    if (path === '/assistant/conversations' && init?.method === 'POST') return { id: 'c1', messages: [] }
    if (path === '/assistant/conversations/c1/messages') {
      return { id: 'c1', messages: [{ role: 'assistant', text: 'Comece pelas **2 verificações** a falhar.', sources: [], organizationSources: [], notAnswered: false, heldForReview: false, createdAt: '2026-12-14T10:00:00Z' }] }
    }
    if (path === '/assistant/conversations/c1') return undefined
    throw new Error(`unexpected ${path}`)
  })
  const host = {
    tenantId: 't', organization: { id: 't', slug: 'acme', name: 'Acme' }, organizations: [], user: { id: 'u', name: 'Rui', roles: ['responsible'] },
    can, api: api as PluginHost['api'], reauthenticate: async () => {},
  } as PluginHost
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PluginHostContext.Provider value={host}><PaneModeContext.Provider value={pane}><MemoryRouter><AuditReadinessPage /></MemoryRouter></PaneModeContext.Provider></PluginHostContext.Provider>
    </QueryClientProvider>,
  )
  return api
}

describe('AuditReadinessPage', () => {
  it('shows each framework with its state, the split between platform and team, and the next steps in order', async () => {
    renderPage(READINESS)

    expect(await screen.findByText('Ainda em preparação')).toBeTruthy()
    expect(screen.getByText('62%')).toBeTruthy()
    expect(screen.getByText(/9/)).toBeTruthy()
    const steps = screen.getAllByRole('listitem').filter((li) => /Corrigir|Fechar/.test(li.textContent ?? ''))
    expect(steps.map((li) => li.textContent)).toEqual([
      expect.stringContaining('Corrigir 2 verificações automáticas que falham.'),
      expect.stringContaining('Fechar 3 ações em atraso do plano.'),
      expect.stringContaining('Fechar 7 lacunas que ainda faltam.'),
    ])
  })

  it('says nothing is missing when everything is ready', async () => {
    renderPage({ ...READINESS, frameworks: [{ ...READINESS.frameworks[0], status: 'READY', coverage: 1, openGaps: 0 }], steps: [] })

    expect(await screen.findByText(/Nada em falta/)).toBeTruthy()
  })

  it('invites the person to finish the assessment when none is validated', async () => {
    renderPage({ frameworks: [], system: { checksPassing: 0, checksFailing: 0 }, team: { openGaps: 0, overdueActions: 0, nextDueOn: null }, steps: [] })

    expect(await screen.findByText('Ainda não há avaliação validada')).toBeTruthy()
  })

  it('never shows an unknown coverage as 0%', async () => {
    renderPage({ ...READINESS, frameworks: [{ ...READINESS.frameworks[0], status: 'UNKNOWN', coverage: null, openGaps: null }] })

    expect(await screen.findByText('Estado ainda desconhecido')).toBeTruthy()
    expect(screen.queryByText('0%')).toBeNull()
  })

  it('asks the assistant for a summary only when the person clicks, and labels it as AI', async () => {
    const api = renderPage(READINESS)
    await screen.findByText('Ainda em preparação')
    expect(api.mock.calls.some(([p]) => String(p).startsWith('/assistant/'))).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Resumir com IA' }))

    await waitFor(() => expect(screen.getByText(/2 verificações/)).toBeTruthy())
    expect(screen.getAllByText(/gerado por IA/i).length).toBeGreaterThan(0)
  })

  it('does not offer the AI summary to someone who may not ask the assistant', async () => {
    renderPage(READINESS, (resource) => resource !== 'conversation')

    await screen.findByText('Ainda em preparação')
    expect(screen.queryByRole('button', { name: 'Resumir com IA' })).toBeNull()
  })

  it('beside the chat shows one line per framework, the steps, and the figures only behind a disclosure', async () => {
    renderPage(READINESS, () => true, true)

    expect(await screen.findByText('62%')).toBeTruthy()
    expect(screen.getAllByText(/7 lacunas/).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('listitem').filter((li) => /Corrigir|Fechar/.test(li.textContent ?? ''))).toHaveLength(3)
    expect(screen.queryByText('A plataforma verifica sozinha')).toBeNull()
    expect(screen.queryByRole('button', { name: /Resumir/ })).toBeNull()
    expect(screen.getByText('Em números').closest('details')).toBeTruthy()
  })
})
