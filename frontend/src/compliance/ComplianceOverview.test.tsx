import { SCORE_HISTORY_PATH } from '../trend/trend'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { ApiError, PluginHostContext, type PluginHost } from '@alinha/plugin-sdk'
import { ClientHomePage } from '../pages/ClientHomePage'
import { ConsultantOverviewPage } from '../pages/DashboardReportsPage'
import { ASSETS_COUNT_PATH, CONSULTANTS_PATH, MEMBERS_PATH, TASKS_PATH } from '../home/useClientHomeData'
import { roadmapPath, ROADMAPS_PATH, SUMMARY_PATH, TOP_RISKS_PATH, type ClientDashboard } from './compliance'

const NIS2 = { framework: 'nis2-qnrcs', frameworkTitle: 'NIS2 (QNRCS)', validated: true }
const SOC = { framework: 'soc-cmm', frameworkTitle: 'Maturidade do SOC (SOC-CMM)', validated: true }
const NIS2_ROADMAP = roadmapPath('nis2-qnrcs')
const SOC_ROADMAP = roadmapPath('soc-cmm')

afterEach(cleanup)
afterEach(() => vi.unstubAllGlobals())

const ACME = { id: 't-acme', slug: 'acme', name: 'Acme, Lda.' }
const SCOPE = { answers: {}, result: null, qualification: null, nis2: { classification: 'important', official: false, suggested: 'important' }, entityTypes: [] }
/** The n-th assessment is updated a day after the one before it, so the last one listed is the latest. */
const assessment = (status: string, n = 0, framework = 'nis2-qnrcs') => ({
  id: `a${n + 1}`, framework, catalogueVersion: 1, status,
  progress: { answered: 10, total: 10 }, createdAt: '2026-11-20T10:00:00Z', updatedAt: `2026-11-${25 + n}T10:00:00Z`,
})

const DASHBOARD: ClientDashboard = {
  frameworks: [{
    framework: 'nis2-qnrcs', catalogueVersion: 1, assessmentId: 'a1', engineVersion: 'compliance-engine/1', coverage: 0.62, openGaps: 7,
    validatedAt: '2026-11-28T10:00:00Z',
  }],
  evidence: [
    { provider: 'code-repository', satisfied: 4, notSatisfied: 1, lastCollectedAt: '2026-12-01T08:00:00Z' },
    { provider: 'external-surface', satisfied: 3, notSatisfied: 0, lastCollectedAt: '2026-12-02T08:00:00Z' },
  ],
  consultant: { name: 'Marta Sousa', email: 'marta@alinha.pt', emergencyPhone: '+351912345678' },
}

const ROADMAP = {
  actions: [
    { id: 'x1', title: 'Ativar o segundo fator nos acessos remotos', dueOn: '2020-01-10', rank: 1 },
    { id: 'x2', title: 'Isolar as cópias de segurança da rede', dueOn: '2099-03-01', rank: 2 },
    { id: 'x3', title: 'Política de segurança aprovada', dueOn: null, rank: 3 },
  ],
}

const RISKS = {
  items: [
    { id: 'r1', threat: 'Ransomware', plainLanguage: 'Um vírus pode parar a produção durante dias.', level: 'high' },
    { id: 'r2', threat: 'Phishing', plainLanguage: null, level: 'medium' },
  ],
  page: 0, pageSize: 3, total: 2,
}

type Answers = Partial<Record<string, () => unknown>>

function renderHome(
  status: string | { items: ReturnType<typeof assessment>[] },
  answers: Answers = {},
  can: PluginHost['can'] = () => true,
  area: 'client' | 'consultant' = 'client',
) {
  const items = typeof status === 'string' ? [assessment(status)] : status.items
  const routes: Answers = {
    '/organization/scope': () => SCOPE,
    '/assessment/assessments?page=0&pageSize=100': () => ({ items, page: 0, pageSize: 20, total: items.length }),
    [SUMMARY_PATH]: () => DASHBOARD,
    [SCORE_HISTORY_PATH]: () => ({ items: [] }),
    [ROADMAPS_PATH]: () => [{ framework: 'nis2-qnrcs', frameworkTitle: 'NIS2 (QNRCS)', validated: true }],
    [NIS2_ROADMAP]: () => ROADMAP,
    [TOP_RISKS_PATH]: () => RISKS,
    // The client home's checklist and context (dashboard-reports#22).
    [ASSETS_COUNT_PATH]: () => ({ items: [], page: 0, pageSize: 1, total: 0 }),
    [MEMBERS_PATH]: () => [],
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
    user: area === 'client' ? { id: 'u1', name: 'Rui Almeida', roles: ['responsible'] } : { id: 'u2', name: 'Marta Sousa', roles: ['consultant'] },
    can, api: api as PluginHost['api'], reauthenticate: async () => {},
  }
  const path = area === 'client' ? '/org/acme/dashboard' : '/portfolio/acme/dashboard'
  const page = area === 'client' ? <ClientHomePage /> : <ConsultantOverviewPage />
  const router = createMemoryRouter([{ path, element: page }], { initialEntries: [path] })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PluginHostContext.Provider value={host}><RouterProvider router={router} /></PluginHostContext.Provider>
    </QueryClientProvider>,
  )
  return api
}

const card = async (title: string) => (await screen.findByRole('heading', { level: 3, name: title })).closest('div')!
const asked = (api: ReturnType<typeof vi.fn>, path: string) => api.mock.calls.some(([p]) => p === path)

/** The PDF export's own fetch (it leaves `host.api`, which reads JSON only): a PDF, or [status]. */
function reportDownload(status = 200) {
  URL.createObjectURL = vi.fn(() => 'blob:report')
  URL.revokeObjectURL = vi.fn()
  const fetchFn = vi.fn(async () => new Response('%PDF-1.7', { status, headers: { 'Content-Type': 'application/pdf' } }))
  vi.stubGlobal('fetch', fetchFn)
  return { fetchFn, calls: fetchFn }
}

describe('the compliance dashboard on the client home (#4)', () => {
  it('shows the score per area, from the engine, with the line that no AI is involved (#area-score)', async () => {
    const withAreas = {
      ...DASHBOARD,
      frameworks: [{
        ...DASHBOARD.frameworks[0]!,
        areas: {
          mappingVersion: 1, engineVersion: 'compliance-engine/1', unmappedControls: 0,
          areas: [
            { area: 'people', coverage: 0.5, evaluatedControls: 2, compliantControls: 1 },
            { area: 'technology', coverage: 1, evaluatedControls: 3, compliantControls: 3 },
            { area: 'processes', coverage: null, evaluatedControls: 0, compliantControls: 0 },
          ],
        },
      }],
    }
    renderHome('validated', { [SUMMARY_PATH]: () => withAreas })

    const areas = await card('Pontuação por área')
    expect(await within(areas).findByText('Pessoas')).toBeTruthy()
    expect(within(areas).getByText('100%')).toBeTruthy()
    expect(within(areas).getByText('Sem medidas avaliadas')).toBeTruthy()
    expect(within(areas).getByText(/sem inteligência artificial/)).toBeTruthy()
  })

  it('after validation shows coverage, deadlines, top risks, evidence and the consultant', async () => {
    renderHome('validated')

    const coverage = await card('Cobertura por regulamento')
    expect(await within(coverage).findByText('62%')).toBeTruthy()
    expect(within(coverage).getByText('NIS2 (QNRCS)')).toBeTruthy()
    expect(within(coverage).getByText('7')).toBeTruthy()
    // From the roadmap: the late action, none due within 14 days (the other one is in 2099), and the way to the plan.
    expect(within(coverage).getByText(/em atraso/).textContent).toBe('1 ação em atraso · 0 ações a vencer')
    expect(within(coverage).getByRole('link', { name: 'Ver plano' }).getAttribute('href')).toBe('/org/acme/assessment/roadmap')

    const deadlines = await card('Próximos prazos')
    expect(within(deadlines).getByText('1 ação: Ativar o segundo fator nos acessos remotos · NIS2 (QNRCS)')).toBeTruthy()
    const due = await within(deadlines).findAllByRole('listitem')
    expect(due.map((li) => li.textContent)).toEqual([expect.stringContaining('Isolar as cópias')])
    expect(due[0]!.textContent).toContain('NIS2 (QNRCS)')

    const risks = await card('Riscos principais')
    expect(await within(risks).findByText('Um vírus pode parar a produção durante dias.')).toBeTruthy()
    expect(within(risks).getByText('Phishing')).toBeTruthy()

    const evidence = await card('Verificações automáticas')
    expect(within(evidence).getByText('Repositório de código')).toBeTruthy()
    expect(within(evidence).getByText('1 com falhas')).toBeTruthy()
    expect(within(evidence).getByText('Tudo em ordem')).toBeTruthy()

    const consultant = await card('Contacto para urgências')
    expect(within(consultant).getByText('Marta Sousa')).toBeTruthy()
    expect(within(consultant).getByRole('link', { name: 'marta@alinha.pt' }).getAttribute('href')).toBe('mailto:marta@alinha.pt')
    expect(within(consultant).getByRole('link', { name: '+351 912 345 678' }).getAttribute('href')).toBe('tel:+351912345678')
  })

  it('before validation shows no dashboard and asks for none of its data', async () => {
    const api = renderHome('evaluated')

    expect(await screen.findByText('Submetida para validação')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Conformidade' })).toBeNull()
    // The PDF export is only offered on the dashboard: nothing is approved to give a board yet (#5).
    expect(screen.queryByRole('button', { name: /Exportar PDF/ })).toBeNull()
    expect(asked(api, SUMMARY_PATH) || asked(api, ROADMAPS_PATH) || asked(api, TOP_RISKS_PATH)).toBe(false)
  })

  it('once validated, the PDF export downloads the organization report (dashboard-reports#5)', async () => {
    const { fetchFn, calls } = reportDownload()
    renderHome('validated')

    fireEvent.click(await screen.findByRole('button', { name: /Exportar PDF/ }))

    await waitFor(() => expect(calls).toHaveBeenCalled())
    expect(fetchFn).toHaveBeenCalledWith('/api/dashboard-reports/export', expect.objectContaining({
      headers: { 'X-Alinha-Tenant': ACME.id },
    }))
  })

  it('a refused export says so, keeping the dashboard on screen', async () => {
    reportDownload(409)
    renderHome('validated')

    fireEvent.click(await screen.findByRole('button', { name: /Exportar PDF/ }))

    expect((await screen.findByRole('alert')).textContent).toContain('depois de a consultoria validar')
  })

  it('without dashboard:read (an analyst) there is no dashboard', async () => {
    const api = renderHome('validated', {}, (resource) => resource !== 'dashboard')

    expect(await screen.findByText('Resultados e plano de ação validados')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Conformidade' })).toBeNull()
    expect(asked(api, SUMMARY_PATH)).toBe(false)
  })

  it('says how many controls are in place out of the evaluated ones, only when the total is known', async () => {
    renderHome('validated', {
      [SUMMARY_PATH]: () => ({ ...DASHBOARD, frameworks: [{ ...DASHBOARD.frameworks[0], coverage: 0.3, evaluatedControls: 100 }] }),
    })
    const coverage = await card('Cobertura por regulamento')
    expect(await within(coverage).findByText('30 de 100')).toBeTruthy()
    expect(within(coverage).getByText(/controlos cumpridos/)).toBeTruthy()
    expect(within(coverage).getByText(/Medidas por cumprir/)).toBeTruthy()
  })

  it('shows no "de" count when the total of controls is unknown', async () => {
    renderHome('validated')
    const coverage = await card('Cobertura por regulamento')
    expect(await within(coverage).findByText(/Medidas por cumprir/)).toBeTruthy()
    expect(within(coverage).queryByText(/controlos cumpridos/)).toBeNull()
  })

  it('an unknown figure is "—", never 0', async () => {
    renderHome('validated', {
      [SUMMARY_PATH]: () => ({
        ...DASHBOARD,
        frameworks: [{ ...DASHBOARD.frameworks[0], coverage: null, openGaps: null }],
        consultant: { name: 'Marta Sousa', email: null, emergencyPhone: null },
      }),
    })

    const coverage = await card('Cobertura por regulamento')
    expect((await within(coverage).findAllByText('—')).length).toBe(2)
    expect(within(coverage).queryByRole('progressbar')).toBeNull()
    expect(within(await card('Contacto para urgências')).queryByRole('link')).toBeNull()
  })

  it('when the identity provider did not answer, the contact is unavailable and no one is named', async () => {
    renderHome('validated', { [SUMMARY_PATH]: () => ({ ...DASHBOARD, consultant: { name: null, email: null, emergencyPhone: null } }) })

    const contact = await card('Contacto para urgências')
    expect(await within(contact).findByText('Não foi possível obter o contacto neste momento. Tente de novo mais tarde.')).toBeTruthy()
    expect(within(contact).queryByText('Nome por indicar')).toBeNull()
    expect(within(contact).queryByRole('link')).toBeNull()
  })

  it('a consultant without an emergency phone shows the e-mail only (FR34)', async () => {
    renderHome('validated', { [SUMMARY_PATH]: () => ({ ...DASHBOARD, consultant: { ...DASHBOARD.consultant!, emergencyPhone: null } }) })

    const contact = await card('Contacto para urgências')
    expect(await within(contact).findByRole('link', { name: 'marta@alinha.pt' })).toBeTruthy()
    expect(within(contact).queryByText(/Telefone de emergência/)).toBeNull()
  })

  it('no roadmap yet and a closed register say so, without failing the other cards', async () => {
    renderHome('validated', {
      [ROADMAPS_PATH]: () => [],
      [TOP_RISKS_PATH]: () => { throw new ApiError(409, TOP_RISKS_PATH, undefined, { code: 'ROADMAP_NOT_VALIDATED' }) },
    })

    expect(await within(await card('Próximos prazos')).findByText('Os prazos do plano de ação ainda não aparecem aqui.')).toBeTruthy()
    expect(await within(await card('Riscos principais')).findByText('Os riscos aparecem depois de a avaliação ser validada.')).toBeTruthy()
    expect(await within(await card('Cobertura por regulamento')).findByText('62%')).toBeTruthy()
  })

  it('a card whose data fails offers to try again, and the others still show', async () => {
    renderHome('validated', { [SUMMARY_PATH]: () => { throw new ApiError(500, SUMMARY_PATH) } })

    const coverage = await card('Cobertura por regulamento')
    expect(await within(coverage).findByText('Não foi possível carregar estes dados.')).toBeTruthy()
    expect(within(coverage).getByRole('button', { name: 'Tentar de novo: Cobertura por regulamento' })).toBeTruthy()
    // The three summary cards fail together; each retry says which card it is for.
    expect(within(await card('Verificações automáticas')).getByRole('button', { name: 'Tentar de novo: Verificações automáticas' })).toBeTruthy()
    expect(await within(await card('Riscos principais')).findByText('Phishing')).toBeTruthy()
  })

  it('a roadmap or register the role cannot read (403) is not there, not a failure', async () => {
    renderHome('validated', {
      [ROADMAPS_PATH]: () => { throw new ApiError(403, ROADMAPS_PATH) },
      [TOP_RISKS_PATH]: () => { throw new ApiError(403, TOP_RISKS_PATH) },
    })

    expect(await within(await card('Próximos prazos')).findByText('Os prazos do plano de ação ainda não aparecem aqui.')).toBeTruthy()
    expect(await within(await card('Riscos principais')).findByText('Os riscos aparecem depois de a avaliação ser validada.')).toBeTruthy()
    expect(screen.queryByText('Não foi possível carregar estes dados.')).toBeNull()
  })

  it('more overdue actions than slots never hide the next deadline', async () => {
    const missed = [1, 2, 3, 4].map((i) => ({ id: `m${i}`, title: `Ação atrasada ${i}`, dueOn: `2020-01-0${i}`, rank: i }))
    renderHome('validated', {
      [NIS2_ROADMAP]: () => ({ actions: [...missed, { id: 'n1', title: 'Rever as permissões de acesso', dueOn: '2099-01-01', rank: 9 }] }),
    })

    const deadlines = await card('Próximos prazos')
    expect(await within(deadlines).findByText('4 ações com o prazo ultrapassado')).toBeTruthy()
    expect(within(deadlines).getByRole('list', { name: 'Próximos prazos' }).textContent).toContain('Rever as permissões de acesso')
  })

  it('shows the deadlines of every framework together, each with its framework (one roadmap per framework)', async () => {
    renderHome('validated', {
      [ROADMAPS_PATH]: () => [{ framework: 'nis2-qnrcs', frameworkTitle: 'NIS2 (QNRCS)', validated: true }, { framework: 'soc-cmm', frameworkTitle: 'Maturidade do SOC (SOC-CMM)', validated: true }],
      [NIS2_ROADMAP]: () => ({ actions: [{ id: 'n1', title: 'Isolar as cópias de segurança da rede', dueOn: '2099-03-01', rank: 1 }] }),
      [SOC_ROADMAP]: () => ({ actions: [{ id: 's1', title: 'Definir os casos de uso do SOC', dueOn: '2099-02-01', rank: 1 }] }),
    })

    const deadlines = await card('Próximos prazos')
    const due = await within(deadlines).findAllByRole('listitem')
    expect(due.map((li) => li.textContent)).toEqual([
      expect.stringContaining('Definir os casos de uso do SOC'),
      expect.stringContaining('Isolar as cópias'),
    ])
    expect(due[0]!.textContent).toContain('Maturidade do SOC (SOC-CMM)')
    expect(due[1]!.textContent).toContain('NIS2 (QNRCS)')
  })

  it("a framework's roadmap that fails fails the card, with a retry, and keeps the other cards", async () => {
    renderHome('validated', {
      [ROADMAPS_PATH]: () => [{ framework: 'nis2-qnrcs', frameworkTitle: 'NIS2 (QNRCS)', validated: true }, { framework: 'soc-cmm', frameworkTitle: 'Maturidade do SOC (SOC-CMM)', validated: true }],
      [SOC_ROADMAP]: () => { throw new ApiError(500, SOC_ROADMAP) },
    })

    const deadlines = await card('Próximos prazos')
    expect(await within(deadlines).findByRole('button', { name: 'Tentar de novo: Próximos prazos' })).toBeTruthy()
    expect(await within(await card('Riscos principais')).findByText('Phishing')).toBeTruthy()
  })

  it('a roadmap gone between the list and its read (404) has no deadlines, not a failure', async () => {
    renderHome('validated', {
      [ROADMAPS_PATH]: () => [{ framework: 'nis2-qnrcs', frameworkTitle: 'NIS2 (QNRCS)', validated: true }, { framework: 'soc-cmm', frameworkTitle: 'Maturidade do SOC (SOC-CMM)', validated: true }],
      [SOC_ROADMAP]: () => { throw new ApiError(404, SOC_ROADMAP, undefined, { code: 'ROADMAP_NOT_FOUND' }) },
    })

    const deadlines = await card('Próximos prazos')
    expect(await within(deadlines).findByText(/Isolar as cópias/)).toBeTruthy()
    expect(within(deadlines).queryByRole('alert')).toBeNull()
  })

  it('the client only gets the deadlines of validated roadmaps; the consultant gets every one', async () => {
    const answers = {
      [ROADMAPS_PATH]: () => [NIS2, { ...SOC, validated: false }],
      [SOC_ROADMAP]: () => ({ actions: [{ id: 's1', title: 'Definir os casos de uso do SOC', dueOn: '2099-02-01', rank: 1 }] }),
    }
    const api = renderHome('validated', answers)

    const deadlines = await card('Próximos prazos')
    expect(await within(deadlines).findByText(/Isolar as cópias/)).toBeTruthy()
    expect(within(deadlines).queryByText(/Definir os casos de uso do SOC/)).toBeNull()
    expect(asked(api, SOC_ROADMAP)).toBe(false)

    cleanup()
    renderHome('validated', answers, () => true, 'consultant')
    expect(await within(await card('Próximos prazos')).findByText(/Definir os casos de uso do SOC/)).toBeTruthy()
  })

  it('with no validated roadmap yet the client reads that the deadlines are not there yet', async () => {
    renderHome('validated', { [ROADMAPS_PATH]: () => [{ ...NIS2, validated: false }] })

    expect(await within(await card('Próximos prazos')).findByText('Os prazos do plano de ação ainda não aparecem aqui.')).toBeTruthy()
  })

  it('when the list of roadmaps fails, the card offers to try again and then shows the deadlines', async () => {
    let fail = true
    renderHome('validated', {
      [ROADMAPS_PATH]: () => {
        if (fail) throw new ApiError(500, ROADMAPS_PATH)
        return [NIS2]
      },
    })

    const deadlines = await card('Próximos prazos')
    const retry = await within(deadlines).findByRole('button', { name: 'Tentar de novo: Próximos prazos' })
    fail = false
    fireEvent.click(retry)
    expect(await within(await card('Próximos prazos')).findByText(/Isolar as cópias/)).toBeTruthy()
  })

  it('a newer draft (a reassessment or another framework) keeps the validated dashboard', async () => {
    renderHome({ items: [assessment('validated', 0), assessment('draft', 1, 'soc-cmm')] })

    // The draft has every question answered, so the card asks to submit it (alinha#44).
    // Both the card and the checklist's step link to it.
    expect((await screen.findAllByText('Rever e submeter')).length).toBe(2)
    expect(await within(await card('Cobertura por regulamento')).findByText('62%')).toBeTruthy()
  })

  it('the consultant sees the same cards on the client overview, without the contact card', async () => {
    renderHome('validated', {}, () => true, 'consultant')

    expect(await within(await card('Cobertura por regulamento')).findByText('62%')).toBeTruthy()
    expect(await within(await card('Riscos principais')).findByText('Phishing')).toBeTruthy()
    expect(screen.queryByRole('heading', { level: 3, name: 'Contacto para urgências' })).toBeNull()
  })

  it('the consultant without dashboard:read sees no dashboard', async () => {
    const api = renderHome('validated', {}, (resource) => resource !== 'dashboard', 'consultant')

    expect(await screen.findByText('O plano de ação foi validado')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Conformidade' })).toBeNull()
    expect(asked(api, SUMMARY_PATH)).toBe(false)
  })

  it('a new organization: no validated evaluation, no evidence, no consultant yet', async () => {
    renderHome('validated', { [SUMMARY_PATH]: () => ({ frameworks: [], evidence: [], consultant: null }) })

    expect(await within(await card('Cobertura por regulamento')).findByText('Aparece depois de a primeira avaliação ser validada.')).toBeTruthy()
    expect(within(await card('Verificações automáticas')).getByRole('link', { name: 'Ver integrações' })).toBeTruthy()
    expect(within(await card('Contacto para urgências')).getByText('Ainda não há um contacto disponível para a sua organização.')).toBeTruthy()
  })
})
