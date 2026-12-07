import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { ApiError, PluginHostContext, type PluginHost } from '@alinha/plugin-sdk'
import { ClientHomePage, ConsultantOverviewPage } from './DashboardReportsPage'

afterEach(cleanup)

const ACME = { id: 't-acme', slug: 'acme', name: 'Acme, Lda.' }

const scope = (answered: boolean, official = false) => ({
  answers: answered ? {} : null,
  result: null,
  qualification: null,
  nis2: answered ? { classification: 'important', official, suggested: 'important' } : null,
  entityTypes: [],
})

const assessment = (status: string) => ({
  id: 'a1', framework: 'nis2-qnrcs', catalogueVersion: 1, status,
  progress: { answered: 4, total: 10 }, createdAt: '2026-11-20T10:00:00Z', updatedAt: '2026-11-25T10:00:00Z',
})

function renderAt(
  page: 'client' | 'consultant',
  api: (path: string) => Promise<unknown>,
  can: PluginHost['can'] = () => true,
) {
  const host: PluginHost = {
    tenantId: ACME.id,
    organization: ACME,
    organizations: [ACME],
    user: { id: 'u1', name: 'Rui Almeida', roles: [page === 'client' ? 'responsible' : 'consultant'] },
    can,
    api: vi.fn(api) as PluginHost['api'],
    reauthenticate: async () => {},
  }
  const base = page === 'client' ? '/org/acme' : '/portfolio/acme'
  const router = createMemoryRouter(
    [{ path: `${base}/dashboard`, element: page === 'client' ? <ClientHomePage /> : <ConsultantOverviewPage /> }],
    { initialEntries: [`${base}/dashboard`] },
  )
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PluginHostContext.Provider value={host}>
        <RouterProvider router={router} />
      </PluginHostContext.Provider>
    </QueryClientProvider>,
  )
  return host
}

const answering = (scopeBody: unknown, items: unknown[]) => async (path: string) => {
  if (path === '/organization/scope') return scopeBody
  if (path === '/assessment/assessments?page=0&pageSize=100') return { items, page: 0, pageSize: 20, total: items.length }
  throw new Error(`unexpected ${path}`)
}

describe('ClientHomePage (dashboard-reports#22)', () => {
  it('greets the person and asks for the scope first', async () => {
    renderAt('client', answering(scope(false), []))
    expect(await screen.findByRole('heading', { level: 1, name: 'Olá, Rui' })).toBeTruthy()
    expect((await screen.findByRole('link', { name: /Responder ao âmbito/ })).getAttribute('href')).toBe('/org/acme/organization/scope')
    expect(screen.queryByText('Em construção')).toBeNull()
  })

  it('before registering, the scope answers 404 and the home still asks for it', async () => {
    renderAt('client', async (path) => {
      if (path === '/organization/scope') throw new ApiError(404, path, undefined, { code: 'ORGANIZATION_NOT_REGISTERED' })
      return { items: [] }
    })
    expect(await screen.findByRole('link', { name: /Responder ao âmbito/ })).toBeTruthy()
  })

  it('with the scope answered, starts the assessment and shows the NIS2 classification', async () => {
    renderAt('client', answering(scope(true), []))
    expect((await screen.findByRole('link', { name: /Começar avaliação/ })).getAttribute('href')).toBe('/org/acme/assessment')
    expect(screen.getByText('Entidade importante')).toBeTruthy()
    expect(screen.getByText('Indicativa')).toBeTruthy()
  })

  it('a draft shows its progress and continues', async () => {
    renderAt('client', answering(scope(true, true), [assessment('draft')]))
    expect(await screen.findByText('4 de 10 perguntas respondidas')).toBeTruthy()
    expect((screen.getByRole('progressbar', { name: 'Progresso da avaliação' })).getAttribute('aria-valuenow')).toBe('4')
    expect(screen.getByRole('link', { name: /Continuar avaliação/ })).toBeTruthy()
    expect(screen.getByText('Oficial (CNCS)')).toBeTruthy()
  })

  it('a submitted assessment waits for validation, with nothing to click', async () => {
    renderAt('client', answering(scope(true), [assessment('evaluated')]))
    expect(await screen.findByRole('heading', { name: 'A aguardar validação' })).toBeTruthy()
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('a validated assessment points to the risks', async () => {
    renderAt('client', answering(scope(true), [assessment('validated')]))
    expect((await screen.findByRole('link', { name: /Ver riscos/ })).getAttribute('href')).toBe('/org/acme/risks')
  })

  it('someone who cannot read the assessment is sent to their tasks, without asking for it', async () => {
    const host = renderAt('client', answering(scope(true), []), (resource) => resource !== 'assessment')
    expect((await screen.findByRole('link', { name: /Ver as minhas tarefas/ })).getAttribute('href')).toBe('/org/acme/tasks')
    expect((host.api as ReturnType<typeof vi.fn>).mock.calls.map(([p]) => p)).not.toContain('/assessment/assessments?page=0&pageSize=100')
  })

  it('shows an error with a retry when the scope does not load', async () => {
    renderAt('client', async () => { throw new ApiError(500, '/organization/scope') })
    expect(await screen.findByRole('button', { name: /Tentar de novo/ })).toBeTruthy()
  })
})

describe('ConsultantOverviewPage (dashboard-reports#22)', () => {
  it('a submitted assessment is a pending validation for the consultant', async () => {
    renderAt('consultant', answering(scope(true), [assessment('submitted')]))
    expect(await screen.findByText('Validação pendente')).toBeTruthy()
    expect((screen.getByRole('link', { name: /Ver rastreabilidade/ })).getAttribute('href')).toBe('/portfolio/acme/traceability')
  })

  it('says when the client has not answered the scope', async () => {
    renderAt('consultant', answering(scope(false), []))
    expect(await screen.findByRole('heading', { name: 'O cliente ainda não respondeu às perguntas de âmbito' })).toBeTruthy()
    expect(screen.queryByText('Em construção')).toBeNull()
  })
})
