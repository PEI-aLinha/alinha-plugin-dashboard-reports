import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { ApiError, PluginHostContext, type PluginHost } from '@alinha/plugin-sdk'
import { ClientHomePage } from './ClientHomePage'
import { ASSETS_COUNT_PATH, CONSULTANTS_PATH, MEMBERS_PATH, RISKS_PATH, TASKS_PATH } from '../home/useClientHomeData'

afterEach(cleanup)

const ACME = { id: 't-acme', slug: 'acme', name: 'Acme, Lda.' }
const ASSESSMENTS_PATH = '/assessment/assessments?page=0&pageSize=100'

const scope = (answered: boolean, official = false) => ({
  answers: answered ? {} : null,
  result: null,
  qualification: null,
  nis2: answered ? { classification: 'important', official, suggested: 'important' } : null,
  entityTypes: [],
})

const assessment = (status: string, answered = 4) => ({
  id: 'a1', framework: 'nis2-qnrcs', catalogueVersion: 1, status,
  progress: { answered, total: 10 }, createdAt: '2026-11-20T10:00:00Z', updatedAt: '2026-11-25T10:00:00Z',
})

type Answers = Partial<Record<string, () => unknown>>

/** A new organization by default: scope unanswered, nothing registered, nobody invited or assigned. */
function renderHome(answers: Answers = {}, can: PluginHost['can'] = () => true) {
  const routes: Answers = {
    '/organization/scope': () => scope(false),
    [ASSESSMENTS_PATH]: () => ({ items: [], page: 0, pageSize: 100, total: 0 }),
    [ASSETS_COUNT_PATH]: () => ({ items: [], page: 0, pageSize: 1, total: 0 }),
    [MEMBERS_PATH]: () => [{ id: 'u1', name: 'Rui Almeida', email: 'rui@acme.pt', role: 'responsible' }],
    [TASKS_PATH]: () => [],
    [CONSULTANTS_PATH]: () => [],
    ...answers,
  }
  const api = vi.fn(async (path: string) => {
    const answer = routes[path]
    if (!answer) throw new Error(`unexpected ${path}`)
    return answer()
  })
  const host: PluginHost = {
    tenantId: ACME.id, organization: ACME, organizations: [ACME],
    user: { id: 'u1', name: 'Rui Almeida', roles: ['responsible'] },
    can, api: api as PluginHost['api'], reauthenticate: async () => {},
  }
  const router = createMemoryRouter([{ path: '/org/acme/dashboard', element: <ClientHomePage /> }], { initialEntries: ['/org/acme/dashboard'] })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PluginHostContext.Provider value={host}><RouterProvider router={router} /></PluginHostContext.Provider>
    </QueryClientProvider>,
  )
  return api
}

const checklist = async () => (await screen.findByRole('heading', { name: 'O que fazer a seguir' })).closest('section')!
const asked = (api: ReturnType<typeof vi.fn>, path: string) => api.mock.calls.some(([p]) => p === path)

describe('ClientHomePage (dashboard-reports#22, as the prototype)', () => {
  it('a new organization: greeting, the scope note, the assessment card and the checklist', async () => {
    renderHome()
    expect(await screen.findByRole('heading', { level: 1, name: 'Olá, Rui' })).toBeTruthy()
    expect(await screen.findByText('Pode começar pela avaliação quando quiser.')).toBeTruthy()
    const note = screen.getByRole('note')
    expect(within(note).getByRole('link', { name: 'Responder agora' }).getAttribute('href')).toBe('/org/acme/organization/scope')
    expect(screen.getByRole('heading', { level: 2, name: 'Avaliação por começar' })).toBeTruthy()
    // Registering the assets comes first: the card only links to the assessment, quietly.
    expect(screen.getByRole('link', { name: 'Ver a avaliação' }).getAttribute('href')).toBe('/org/acme/assessment')

    const steps = await checklist()
    expect(within(steps).getByText('0 de 5 feitos')).toBeTruthy()
    expect(within(steps).getByText('Convidar o técnico de informática')).toBeTruthy()
    // Only the current step carries its link: adding an asset opens the form.
    expect(within(steps).getByRole('link', { name: 'Adicionar ativo' }).getAttribute('href')).toBe('/org/acme/assets?new=1')
    expect(within(steps).queryByRole('link', { name: 'Convidar' })).toBeNull()
  })

  it('before registering, the scope answers 404 and the home still asks for it', async () => {
    renderHome({ '/organization/scope': () => { throw new ApiError(404, '/organization/scope', undefined, { code: 'ORGANIZATION_NOT_REGISTERED' }) } })
    expect(await screen.findByRole('link', { name: 'Responder agora' })).toBeTruthy()
  })

  it('with assets registered, the next step is inviting the technician; with an analyst, the assessment', async () => {
    renderHome({
      '/organization/scope': () => scope(true),
      [ASSETS_COUNT_PATH]: () => ({ items: [], page: 0, pageSize: 1, total: 7 }),
    })
    const steps = await checklist()
    expect(await within(steps).findByText('1 de 5 feitos')).toBeTruthy()
    expect(within(steps).getByRole('link', { name: 'Convidar' }).getAttribute('href')).toBe('/org/acme/team')
    expect(screen.queryByRole('note')).toBeNull()
    cleanup()

    renderHome({
      '/organization/scope': () => scope(true),
      [ASSETS_COUNT_PATH]: () => ({ items: [], page: 0, pageSize: 1, total: 7 }),
      [MEMBERS_PATH]: () => [{ id: 'u2', name: 'Pedro Almeida', email: null, role: 'analyst' }],
    })
    expect(await screen.findByRole('link', { name: 'Começar avaliação' })).toBeTruthy()
    expect(within(await checklist()).queryByText('Convidar o técnico de informática')).toBeNull()
  })

  it('a draft shows its progress and who still has questions to answer', async () => {
    renderHome({
      '/organization/scope': () => ({ ...scope(true, true), qualification: { actDate: '2026-10-15' } }),
      [ASSESSMENTS_PATH]: () => ({ items: [assessment('draft')], page: 0, pageSize: 100, total: 1 }),
      [MEMBERS_PATH]: () => [
        { id: 'u1', name: 'Rui Almeida', email: null, role: 'responsible' },
        { id: 'u2', name: 'Pedro Almeida', email: null, role: 'analyst' },
      ],
      [TASKS_PATH]: () => [
        { assigneeId: 'u2', type: 'assessment-question', status: 'open' },
        { assigneeId: 'u2', type: 'assessment-question', status: 'open' },
      ],
    })
    expect(await screen.findByRole('heading', { level: 2, name: '4 de 10 perguntas respondidas' })).toBeTruthy()
    expect(screen.getByRole('progressbar', { name: 'Progresso da avaliação' }).getAttribute('aria-valuenow')).toBe('4')
    expect(await screen.findByText('2 perguntas atribuídas a Pedro Almeida · o progresso fica guardado')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Continuar avaliação' }).getAttribute('href')).toBe('/org/acme/assessment')
    expect(screen.getByText(/^Oficial · CNCS · Ato de 15\/10\/2026$/)).toBeTruthy()
  })

  it('a submitted assessment waits for validation, with no bar', async () => {
    renderHome({
      '/organization/scope': () => scope(true),
      [ASSESSMENTS_PATH]: () => ({ items: [assessment('evaluated', 10)], page: 0, pageSize: 100, total: 1 }),
    })
    expect(await screen.findByRole('heading', { level: 2, name: 'Submetida para validação' })).toBeTruthy()
    expect(screen.queryByRole('progressbar', { name: 'Progresso da avaliação' })).toBeNull()
    expect(screen.getByText('A avaliação foi submetida. Avisamos quando os resultados estiverem validados.')).toBeTruthy()
  })

  it('once validated, the risks step sums up the register', async () => {
    const api = renderHome({
      '/organization/scope': () => scope(true),
      [ASSESSMENTS_PATH]: () => ({ items: [assessment('validated', 10)], page: 0, pageSize: 100, total: 1 }),
      [MEMBERS_PATH]: () => [{ id: 'u2', name: 'Pedro Almeida', email: null, role: 'analyst' }],
      [ASSETS_COUNT_PATH]: () => ({ items: [], page: 0, pageSize: 1, total: 7 }),
      [RISKS_PATH]: () => ({
        items: [{ level: 'high', treatment: null }, { level: 'high', treatment: null }, { level: 'low', treatment: 'accept' }],
        page: 0, pageSize: 100, total: 3,
      }),
    }, (resource) => resource !== 'dashboard')
    const steps = await checklist()
    expect(await within(steps).findByText('2 riscos altos por tratar · 3 riscos, 2 em aberto. Comece por esses.')).toBeTruthy()
    expect(within(steps).getByRole('link', { name: 'Ver riscos' }).getAttribute('href')).toBe('/org/acme/risks')
    expect(screen.getByRole('link', { name: 'Ver resultados' }).getAttribute('href')).toBe('/org/acme/assessment/results')
    expect(asked(api, RISKS_PATH)).toBe(true)
  })

  it('before validation, the register is not asked for (it answers 409 to the client)', async () => {
    const api = renderHome({ '/organization/scope': () => scope(true) })
    await checklist()
    expect(asked(api, RISKS_PATH)).toBe(false)
  })

  it('shows the NIS2 classification and the consulting team in the context', async () => {
    renderHome({
      '/organization/scope': () => scope(true),
      [CONSULTANTS_PATH]: () => [{ name: 'Marta Ferreira', email: 'marta@alinha.pt', emergencyPhone: '+351912345678' }],
    })
    const context = await screen.findByRole('region', { name: 'Contexto' })
    expect(await within(context).findByText('Marta Ferreira')).toBeTruthy()
    expect(within(context).getByRole('link', { name: 'marta@alinha.pt' }).getAttribute('href')).toBe('mailto:marta@alinha.pt')
    expect(within(context).getByRole('link', { name: /\+351 912 345 678/ }).getAttribute('href')).toBe('tel:+351912345678')
    expect(within(context).getByRole('link', { name: 'Entidade importante' }).getAttribute('href')).toBe('/org/acme/organization/scope')
    expect(within(context).getByText('Sugestão indicativa · aguarda o CNCS')).toBeTruthy()
  })

  it('says when nobody is assigned yet, and never names anyone when the contact is unknown', async () => {
    renderHome()
    expect(await screen.findByText('A atribuir. Recebe um e-mail quando houver alguém atribuído.')).toBeTruthy()
    cleanup()
    renderHome({ [CONSULTANTS_PATH]: () => [{ name: null, email: null, emergencyPhone: null }] })
    expect(await screen.findByText('Não foi possível obter o contacto neste momento. Tente de novo mais tarde.')).toBeTruthy()
  })

  it('without the team, tasks or assets granted, leaves those parts out and never asks for them', async () => {
    const api = renderHome({}, (resource) => !['member', 'task', 'asset', 'organization-summary'].includes(resource))
    const steps = await checklist()
    expect(within(steps).getByText('0 de 3 feitos')).toBeTruthy()
    expect(within(steps).queryByText('Convidar o técnico de informática')).toBeNull()
    for (const path of [MEMBERS_PATH, TASKS_PATH, ASSETS_COUNT_PATH, CONSULTANTS_PATH]) expect(asked(api, path)).toBe(false)
  })

  it('an enrichment that fails leaves its step out, the rest still shows', async () => {
    renderHome({ [ASSETS_COUNT_PATH]: () => { throw new ApiError(500, ASSETS_COUNT_PATH) } })
    const steps = await checklist()
    expect(await within(steps).findByText('Convidar o técnico de informática')).toBeTruthy()
    expect(within(steps).queryByText('Registar os ativos que conhece')).toBeNull()
  })

  it('without the assessment, no assessment card and no assessment steps', async () => {
    const api = renderHome({}, (resource) => resource !== 'assessment')
    const steps = await checklist()
    expect(within(steps).queryByText('Terminar e submeter a avaliação')).toBeNull()
    expect(screen.queryByRole('progressbar')).toBeNull()
    expect(asked(api, ASSESSMENTS_PATH)).toBe(false)
    // "Acme, Lda." already ends the sentence: never "Lda.." (alinha#44).
    expect(screen.getByText('O ponto de situação de Acme, Lda.')).toBeTruthy()
  })

  it('shows an error with a retry when the scope does not load', async () => {
    renderHome({ '/organization/scope': () => { throw new ApiError(500, '/organization/scope') } })
    expect(await screen.findByRole('button', { name: /Tentar de novo/ })).toBeTruthy()
  })
})
