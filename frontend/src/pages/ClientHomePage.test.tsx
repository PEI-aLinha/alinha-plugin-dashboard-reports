import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { ApiError, PluginHostContext, type PluginHost } from '@alinha/plugin-sdk'
import { ClientHomePage } from './ClientHomePage'
import { ASSETS_COUNT_PATH, CONSULTANTS_PATH, MEMBERS_PATH, TASKS_PATH } from '../home/useClientHomeData'
import { MONITORING_PATH, SURFACE_EVIDENCE_PATH } from '../home/useSurface'
import { RISKS_PATH } from '../home/ConsultantNextSteps'
import { CODE_EVIDENCE_PATH, MY_TASKS_PATH } from '../week/useWeekSources'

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

const monitoring = (over: object = {}) => ({ domain: 'acme.pt', active: false, hosts: [], status: null, lastError: null, ...over })

const evidence = (check: string, outcome: string, informational = false) => ({
  id: `e-${check}`, host: 'acme.pt', check, outcome, informational, details: {}, controlIds: [],
  strength: 'TECHNICALLY_VERIFIED', collectedAt: '2026-12-10T10:00:00Z',
})

type Answers = Partial<Record<string, () => unknown>>

/** A new organization by default: scope unanswered, nothing registered, nobody invited or assigned. */
function renderHome(answers: Answers = {}, can: PluginHost['can'] = () => true) {
  const assistant = { id: 'c1', messages: [{ role: 'assistant', text: 'Resposta da IA sobre o início.', sources: [], organizationSources: [], notAnswered: false, heldForReview: false, createdAt: '2026-12-14T10:00:00Z' }] }
  const routes: Answers = {
    '/organization/scope': () => scope(false),
    [ASSESSMENTS_PATH]: () => ({ items: [], page: 0, pageSize: 100, total: 0 }),
    [ASSETS_COUNT_PATH]: () => ({ items: [], page: 0, pageSize: 1, total: 0 }),
    [MEMBERS_PATH]: () => [{ id: 'u1', name: 'Rui Almeida', email: 'rui@acme.pt', role: 'responsible' }],
    [TASKS_PATH]: () => [],
    [CONSULTANTS_PATH]: () => [],
    [MONITORING_PATH]: () => monitoring(),
    [SURFACE_EVIDENCE_PATH]: () => [],
    [CODE_EVIDENCE_PATH]: () => [],
    [MY_TASKS_PATH]: () => [],
    ...answers,
  }
  const api = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === '/assistant/conversations' && init?.method === 'POST') return { id: 'c1', messages: [] }
    if (path === '/assistant/conversations/c1/messages') return assistant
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

const weekCard = async () => (await screen.findByRole('heading', { name: 'O que fazer esta semana' })).closest('section')!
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
    expect(await within(steps).findByText('Ativar a verificação do site e do email')).toBeTruthy()
    expect(within(steps).getByText('0 de 5 feitos')).toBeTruthy()
    expect(within(steps).getByText('Convidar o técnico de informática')).toBeTruthy()
    // Every open step has its link, its duration and its state; the external checks come first.
    expect(within(steps).getByRole('link', { name: 'Ativar' }).getAttribute('href')).toBe('/org/acme/integrations/external-surface')
    expect(within(steps).getByRole('link', { name: 'Adicionar ativo' }).getAttribute('href')).toBe('/org/acme/assets?new=1')
    expect(within(steps).getAllByText('Não iniciado').length).toBe(5)
    expect(within(steps).getByText('60 min')).toBeTruthy()
  })

  it('before registering, the scope answers 404 and the home still asks for it', async () => {
    renderHome({ '/organization/scope': () => { throw new ApiError(404, '/organization/scope', undefined, { code: 'ORGANIZATION_NOT_REGISTERED' }) } })
    expect(await screen.findByRole('link', { name: 'Responder agora' })).toBeTruthy()
  })

  it('with the checks active, the next step is adding an asset', async () => {
    renderHome({ [MONITORING_PATH]: () => monitoring({ active: true }) })
    const steps = await checklist()
    expect(await within(steps).findByRole('link', { name: 'Adicionar ativo' })).toBeTruthy()
    expect(within(steps).getByText('1 de 5 feitos')).toBeTruthy()
  })

  it('checks paused by a domain change are not done', async () => {
    renderHome({ [MONITORING_PATH]: () => monitoring({ active: true, lastError: 'domain_changed' }) })
    expect(await within(await checklist()).findByRole('link', { name: 'Ativar' })).toBeTruthy()
  })

  it('with assets registered, the next step is inviting the technician; with an analyst, the assessment', async () => {
    renderHome({
      [MONITORING_PATH]: () => monitoring({ active: true }),
      '/organization/scope': () => scope(true),
      [ASSETS_COUNT_PATH]: () => ({ items: [], page: 0, pageSize: 1, total: 7 }),
    })
    const steps = await checklist()
    expect(await within(steps).findByText('2 de 5 feitos')).toBeTruthy()
    expect(within(steps).getByRole('link', { name: 'Convidar' }).getAttribute('href')).toBe('/org/acme/team')
    expect(screen.queryByRole('note')).toBeNull()
    cleanup()

    renderHome({
      [MONITORING_PATH]: () => monitoring({ active: true }),
      '/organization/scope': () => scope(true),
      [ASSETS_COUNT_PATH]: () => ({ items: [], page: 0, pageSize: 1, total: 7 }),
      [MEMBERS_PATH]: () => [{ id: 'u2', name: 'Pedro Almeida', email: null, role: 'analyst' }],
    })
    expect(await screen.findByRole('link', { name: 'Começar avaliação' })).toBeTruthy()
    // The invitation is done, not gone: the count goes up.
    expect(await within(await checklist()).findByText('3 de 5 feitos')).toBeTruthy()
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

  it('once validated, the high risks are on this week\'s list and the finished checklist goes away', async () => {
    const api = renderHome({
      '/organization/scope': () => scope(true),
      [ASSESSMENTS_PATH]: () => ({ items: [assessment('validated', 10)], page: 0, pageSize: 100, total: 1 }),
      [MEMBERS_PATH]: () => [{ id: 'u2', name: 'Pedro Almeida', email: null, role: 'analyst' }],
      [ASSETS_COUNT_PATH]: () => ({ items: [], page: 0, pageSize: 1, total: 7 }),
      [RISKS_PATH]: () => ({
        items: [{ level: 'high', status: 'open' }, { level: 'high', status: 'open' }, { level: 'low', status: 'accepted' }],
        page: 0, pageSize: 100, total: 3,
      }),
      [MONITORING_PATH]: () => monitoring({ active: true }),
    }, (resource) => resource !== 'dashboard' && resource !== 'roadmap')
    const week = await weekCard()
    expect(await within(week).findByText('Acompanhar 2 riscos altos em aberto')).toBeTruthy()
    expect(within(week).getByRole('link', { name: 'Ver riscos' }).getAttribute('href')).toBe('/org/acme/risks')
    await vi.waitFor(() => expect(screen.queryByRole('heading', { name: 'O que fazer a seguir' })).toBeNull())
    expect(screen.getByRole('link', { name: 'Ver resultados' }).getAttribute('href')).toBe('/org/acme/assessment/results')
    expect(asked(api, RISKS_PATH)).toBe(true)
  })

  it('before validation, neither the register nor the roadmaps are asked for', async () => {
    const api = renderHome({ '/organization/scope': () => scope(true) })
    await checklist()
    await weekCard()
    expect(asked(api, RISKS_PATH)).toBe(false)
    expect(asked(api, '/assessment/roadmaps')).toBe(false)
  })

  it('before validation, shows what the external checks found, and lists the failures for this week', async () => {
    renderHome({
      '/organization/scope': () => scope(true),
      [MONITORING_PATH]: () => monitoring({ active: true, status: 'ACTIVE' }),
      [SURFACE_EVIDENCE_PATH]: () => [evidence('dmarc', 'FAIL'), evidence('spf', 'PASS'), evidence('caa', 'FAIL', true)],
    })
    const found = (await screen.findByRole('heading', { name: 'O que encontrámos no seu site e email' })).closest('section')!
    expect(within(found).getByText('1 verificação passou · 1 falhou')).toBeTruthy()
    expect(within(found).getByText('Política contra emails falsificados (DMARC)')).toBeTruthy()
    expect(within(found).getByRole('link', { name: 'Ver os resultados completos' }).getAttribute('href'))
      .toBe('/org/acme/integrations/external-surface')
    const week = await weekCard()
    expect(await within(week).findByText('Corrigir 1 falha no site e no email')).toBeTruthy()
    expect(within(week).getByText('Começar a avaliação')).toBeTruthy()
  })

  it('while the first check runs, says so', async () => {
    renderHome({ [MONITORING_PATH]: () => monitoring({ active: true, status: 'PENDING' }) })
    expect(await screen.findByText('A primeira verificação está a decorrer. Os resultados aparecem aqui.')).toBeTruthy()
  })

  it('this week: open tasks of mine and late ones of the team', async () => {
    const task = (id: string, dueDate: string | null) => ({ id, title: `Tarefa ${id}`, dueDate, status: 'open', assigneeId: 'u2', type: 'x' })
    renderHome({ [MY_TASKS_PATH]: () => [task('m', null)], [TASKS_PATH]: () => [task('m', null), task('t', '2020-01-01')] })
    const week = await weekCard()
    expect(await within(week).findByText('1 tarefa da equipa com o prazo ultrapassado')).toBeTruthy()
    expect(within(week).getByText('Fazer 1 tarefa que tem por fazer')).toBeTruthy()
  })

  it('this week: says when part could not be checked, and never calls what it may not read', async () => {
    renderHome({ [CODE_EVIDENCE_PATH]: () => { throw new ApiError(500, CODE_EVIDENCE_PATH) } })
    const week = await weekCard()
    expect(await within(week).findByText('Não foi possível verificar tudo.')).toBeTruthy()
    expect(within(week).getByRole('button', { name: 'Tentar de novo' })).toBeTruthy()
    cleanup()
    const api = renderHome({}, (resource) => !['external-surface', 'code-repository'].includes(resource))
    await weekCard()
    for (const path of [MONITORING_PATH, SURFACE_EVIDENCE_PATH, CODE_EVIDENCE_PATH]) expect(asked(api, path)).toBe(false)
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

describe('ClientHomePage: the week card groups', () => {
  const validatedHome = {
    '/organization/scope': () => scope(true),
    [ASSESSMENTS_PATH]: () => ({ items: [assessment('validated', 10)], page: 0, pageSize: 100, total: 1 }),
    '/dashboard-reports/summary': () => ({
      frameworks: [], consultant: null,
      evidence: [{ provider: 'external-surface', satisfied: 5, notSatisfied: 0, lastCollectedAt: new Date().toISOString() }],
    }),
    '/dashboard-reports/score-history': () => ({ items: [] }),
    '/assessment/roadmaps': () => [],
    '/risk-assets/risks?page=0&pageSize=3': () => ({ items: [], page: 0, pageSize: 3, total: 0 }),
  }

  it('tells what the platform did on its own, from the real data, apart from what is left to the person', async () => {
    renderHome({ ...validatedHome, [MY_TASKS_PATH]: () => [{ id: 't1', title: 'Rever acessos', dueDate: '2099-01-01', status: 'open', assigneeId: 'u1' }] })
    const week = await weekCard()
    expect(await within(week).findByRole('heading', { name: 'O que o aLinha faz sozinho' })).toBeTruthy()
    expect(within(week).getByText('Verificámos o site e domínio')).toBeTruthy()
    expect(within(week).getByRole('heading', { name: 'O que falta a si' })).toBeTruthy()
    const item = within(week).getByText('Fazer 1 tarefa que tem por fazer').closest('li')!
    expect(within(item).getByText('Você')).toBeTruthy()
    expect(within(item).getByText('01/01/2099')).toBeTruthy()
  })

  it('hides the automatic group before validation, where nothing of the results is read', async () => {
    renderHome({ '/organization/scope': () => scope(true) })
    await weekCard()
    expect(screen.queryByRole('heading', { name: 'O que o aLinha faz sozinho' })).toBeNull()
  })
})

describe('ClientHomePage AI questions', () => {
  it('sends the question clicked to the assistant', async () => {
    const api = renderHome()

    fireEvent.click(await screen.findByRole('button', { name: 'O que faço primeiro?' }))

    expect(await screen.findByText('Resposta da IA sobre o início.')).toBeTruthy()
    const [, init] = api.mock.calls.find(([path]) => path === '/assistant/conversations/c1/messages')!
    expect(JSON.parse((init as RequestInit).body as string).text).toMatch(/O que devo fazer primeiro/)
  })

  it('does not offer it to someone who may not use the assistant', async () => {
    renderHome({}, (resource) => resource !== 'conversation')

    await screen.findByRole('heading', { level: 1, name: 'Olá, Rui' })
    expect(screen.queryByRole('button', { name: 'O que faço primeiro?' })).toBeNull()
  })
})
