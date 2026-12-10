import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { ApiError, PluginHostContext, type PluginHost } from '@alinha/plugin-sdk'
import { ConsultantOverviewPage } from './DashboardReportsPage'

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

function renderAt(api: (path: string) => Promise<unknown>, can: PluginHost['can'] = () => true) {
  const host: PluginHost = {
    tenantId: ACME.id,
    organization: ACME,
    organizations: [ACME],
    user: { id: 'u1', name: 'Marta Ferreira', roles: ['consultant'] },
    can,
    api: vi.fn(api) as PluginHost['api'],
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
  return host
}

const answering = (scopeBody: unknown, items: unknown[]) => async (path: string) => {
  if (path === '/organization/scope') return scopeBody
  if (path === '/assessment/assessments?page=0&pageSize=100') return { items, page: 0, pageSize: 20, total: items.length }
  throw new Error(`unexpected ${path}`)
}

describe('ConsultantOverviewPage (dashboard-reports#22)', () => {
  it('a submitted assessment is a pending validation for the consultant', async () => {
    renderAt(answering(scope(true), [assessment('submitted')]))
    expect(await screen.findByText('Validação pendente')).toBeTruthy()
    // "Acme, Lda." already ends the sentence: never "Lda.." (alinha#44).
    expect(screen.getByText('Ponto de situação de Acme, Lda.')).toBeTruthy()
    expect((screen.getByRole('link', { name: /Rever e validar/ })).getAttribute('href')).toBe('/portfolio/acme/assessment/review')
  })

  it('says when the client has not answered the scope', async () => {
    renderAt(answering(scope(false), []))
    expect(await screen.findByRole('heading', { name: 'O cliente ainda não respondeu às perguntas de âmbito' })).toBeTruthy()
    expect(screen.queryByText('Em construção')).toBeNull()
    expect(screen.getByText('Fica a saber depois de responder às perguntas de âmbito.')).toBeTruthy()
  })

  it('a draft shows its progress and the official NIS2 classification', async () => {
    renderAt(answering(scope(true, true), [assessment('draft')]))
    expect(await screen.findByText('4 de 10 perguntas respondidas')).toBeTruthy()
    expect(screen.getByRole('progressbar', { name: 'Progresso da avaliação' }).getAttribute('aria-valuenow')).toBe('4')
    expect(screen.getByText('Oficial (CNCS)')).toBeTruthy()
  })

  it('a validated assessment points to the risks', async () => {
    renderAt(answering(scope(true), [assessment('validated')]), (resource) => resource !== 'dashboard')
    expect((await screen.findByRole('link', { name: /Ver riscos/ })).getAttribute('href')).toBe('/portfolio/acme/risks')
  })

  it('without the assessment, says it cannot show the situation and never asks for it', async () => {
    const host = renderAt(answering(scope(true), []), (resource) => resource !== 'assessment')
    expect(await screen.findByText('Sem acesso à avaliação deste cliente')).toBeTruthy()
    expect((host.api as ReturnType<typeof vi.fn>).mock.calls.map(([p]) => p)).not.toContain('/assessment/assessments?page=0&pageSize=100')
  })

  it('shows an error with a retry when the scope does not load', async () => {
    renderAt(async () => { throw new ApiError(500, '/organization/scope') })
    expect(await screen.findByRole('button', { name: /Tentar de novo/ })).toBeTruthy()
  })
})
