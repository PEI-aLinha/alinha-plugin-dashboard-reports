import { describe, expect, it } from 'vitest'
import { clientHero, clientSteps, STEP_STATE_LABEL, clientSubtitle, pendingQuestions, type ClientFacts } from './clientHome'
import type { AssessmentItem, HomeState } from './homeState'

const draft = (answered: number): AssessmentItem => ({
  id: 'a1', framework: 'nis2-qnrcs', status: 'draft', progress: { answered, total: 10 }, updatedAt: '2026-11-25T10:00:00Z',
})

const inProgress = (answered: number): HomeState => ({ kind: 'in-progress', assessmentId: 'a1', progress: { answered, total: 10 } })
const waiting: HomeState = { kind: 'waiting', assessmentId: 'a1', status: 'submitted', updatedAt: '2026-11-25T10:00:00Z' }
const validated: HomeState = { kind: 'validated', assessmentId: 'a1', updatedAt: '2026-11-25T10:00:00Z' }

const facts = (state: HomeState | null, overrides: Partial<ClientFacts> = {}): ClientFacts => ({
  scopeAnswered: state !== null && state.kind !== 'scope',
  state,
  latest: null,
  validated: false,
  assets: null,
  analysts: null,
  pending: [],
  surfaceActive: null,
  mayActivate: true,
  ...overrides,
})

const ids = (f: ClientFacts) => clientSteps(f).map((s) => s.id)
const current = (f: ClientFacts) => clientSteps(f).find((s) => !s.done)

describe('clientSteps: duration and state of each step', () => {
  const byId = (f: ClientFacts) => Object.fromEntries(clientSteps(f).map((s) => [s.id, [s.duration, s.state]]))

  it('each step says how long it takes and starts as not started', () => {
    expect(byId(facts({ kind: 'scope' }, { assets: 0, analysts: 0, surfaceActive: false }))).toEqual({
      surface: ['5 min', 'not-started'],
      assets: ['10 min', 'not-started'],
      invite: ['5 min', 'not-started'],
      submit: ['60 min', 'not-started'],
      validation: ['sem tarefa sua', 'not-started'],
    })
  })

  it('a step with data is done; checks paused by a domain change are in progress', () => {
    const f = facts(validated, { validated: true, assets: 7, analysts: 1, surfaceActive: true })
    expect(Object.values(byId(f)).every(([, state]) => state === 'done')).toBe(true)
    expect(byId(facts({ kind: 'start' }, { surfaceActive: false, surfacePaused: true })).surface).toEqual(['5 min', 'in-progress'])
  })

  it('the assessment is in progress once it has answers, done once submitted; validation waits meanwhile', () => {
    expect(byId(facts(inProgress(0)))['submit']).toEqual(['60 min', 'not-started'])
    expect(byId(facts(inProgress(4)))['submit']).toEqual(['60 min', 'in-progress'])
    expect(byId(facts(inProgress(10)))['submit']).toEqual(['60 min', 'in-progress'])
    expect(byId(facts(waiting))).toMatchObject({ submit: ['60 min', 'done'], validation: ['sem tarefa sua', 'in-progress'] })
  })

  it('the state has a plain label', () => {
    expect(STEP_STATE_LABEL).toEqual({ 'not-started': 'Não iniciado', 'in-progress': 'Em curso', done: 'Feito' })
  })
})

describe('clientSteps (the prototype checklist)', () => {
  it('a new organization: external checks first, then assets, invite, submit and validation; the scope is not a step', () => {
    const f = facts({ kind: 'scope' }, { assets: 0, analysts: 0, surfaceActive: false })
    expect(ids(f)).toEqual(['surface', 'assets', 'invite', 'submit', 'validation'])
    expect(current(f)).toMatchObject({ id: 'surface', action: { label: 'Ativar', to: 'integrations/external-surface' } })
  })

  it('who cannot authorize the checks is only sent to look', () => {
    expect(current(facts(null, { surfaceActive: false, mayActivate: false }))?.action?.label).toBe('Ver')
  })

  it('leaves out the steps whose source the person cannot read', () => {
    expect(ids(facts({ kind: 'start' }))).toEqual(['submit', 'validation'])
  })

  it('every step can be completed: the invitation is done once the team has an analyst', () => {
    expect(current(facts({ kind: 'start' }, { assets: 7, analysts: 0 }))).toMatchObject({ id: 'invite', action: { to: 'team' } })
    const done = clientSteps(facts(validated, { validated: true, assets: 7, analysts: 1, surfaceActive: true }))
    expect(done.every((s) => s.done)).toBe(true)
  })

  it('a submitted assessment waits for the consulting team', () => {
    expect(current(facts(waiting))?.id).toBe('validation')
    expect(current(facts(waiting))?.action).toBeUndefined()
  })

  it('a newer draft after a validated one keeps the validation done and asks to submit again', () => {
    const steps = clientSteps(facts(inProgress(2), { validated: true }))
    expect(steps.find((s) => !s.done)?.id).toBe('submit')
    expect(steps.find((s) => s.id === 'validation')?.done).toBe(true)
  })

  it('without the assessment, the steps that depend on it are left out', () => {
    expect(ids(facts(null))).toEqual([])
  })
})

describe('clientHero', () => {
  it('owns the main action only when the assessment is the current step', () => {
    // Assets first: the checklist keeps the main action, the card only links to the assessment.
    expect(clientHero(facts({ kind: 'start' }, { assets: 0 }))).toMatchObject({
      title: 'Avaliação por começar', detail: 'Ainda sem respostas · o progresso fica guardado',
      action: { label: 'Ver a avaliação', to: 'assessment' }, primary: false, progress: null,
    })
    expect(clientHero(facts({ kind: 'start' }, { assets: 3 }))).toMatchObject({ action: { label: 'Começar avaliação' }, primary: true })
  })

  it('a draft without answers is still "por começar", with an empty bar', () => {
    const hero = clientHero(facts(inProgress(0), { latest: draft(0) }))
    expect(hero).toMatchObject({ title: 'Avaliação por começar', action: { label: 'Começar avaliação' }, progress: { answered: 0, total: 10 } })
    expect(hero?.eyebrow).toBe('Avaliação de maturidade · NIS2 (QNRCS)')
  })

  it('in progress, it counts the answers and names who still has questions to answer', () => {
    const hero = clientHero(facts(inProgress(4), {
      latest: draft(4), pending: [{ name: 'Pedro Almeida', count: 2 }, { name: null, count: 1 }],
    }))
    expect(hero).toMatchObject({ title: '4 de 10 perguntas respondidas', action: { label: 'Continuar avaliação' }, primary: true })
    expect(hero?.detail).toBe('2 perguntas atribuídas a Pedro Almeida · 1 pergunta atribuída a um analista · o progresso fica guardado')
  })

  it('with every question answered, it asks to review and submit, not to continue (alinha#44)', () => {
    const hero = clientHero(facts(inProgress(10), { latest: draft(10) }))
    expect(hero).toMatchObject({
      title: 'Todas as perguntas respondidas',
      detail: 'Falta submeter a avaliação · depois a equipa de consultoria revê os resultados',
      action: { label: 'Rever e submeter', to: 'assessment' },
      progress: { answered: 10, total: 10 },
      primary: true,
    })
    expect(clientSteps(facts(inProgress(10))).find((s) => s.id === 'submit')?.action?.label).toBe('Rever e submeter')
    expect(clientSteps(facts(inProgress(9))).find((s) => s.id === 'submit')?.action?.label).toBe('Continuar')
    expect(clientSubtitle(inProgress(10))).toBe('Respondeu a todas as perguntas: falta submeter a avaliação.')
  })

  it('an assessment with no questions is never "all answered"', () => {
    const empty: HomeState = { kind: 'in-progress', assessmentId: 'a1', progress: { answered: 0, total: 0 } }
    expect(clientHero(facts(empty))?.title).toBe('Avaliação por começar')
    expect(clientSubtitle(empty)).toBe('Pode terminar a avaliação quando quiser.')
  })

  it('submitted is a quiet link, validated a button to the results', () => {
    expect(clientHero(facts(waiting))).toMatchObject({
      title: 'Submetida para validação', action: { label: 'Ver avaliação', to: 'assessment' }, primary: false, progress: null,
    })
    expect(clientHero(facts(waiting))?.detail).toMatch(/^Submetida a .+ · a equipa de consultoria está a rever$/)
    expect(clientHero(facts(validated))).toMatchObject({
      title: 'Resultados e plano de ação validados', action: { label: 'Ver resultados', to: 'assessment/results' }, primary: true,
    })
  })

  it('no hero without the assessment', () => {
    expect(clientHero(facts(null))).toBeNull()
  })
})

describe('clientSubtitle', () => {
  it('says what is going on in one line', () => {
    expect(clientSubtitle(null)).toBe('O ponto de situação da sua organização.')
    expect(clientSubtitle({ kind: 'scope' })).toBe('Pode começar pela avaliação quando quiser.')
    expect(clientSubtitle({ kind: 'start' })).toBe('Pode começar pela avaliação quando quiser.')
    expect(clientSubtitle(inProgress(1))).toBe('Pode terminar a avaliação quando quiser.')
    expect(clientSubtitle(waiting)).toBe('A avaliação foi submetida. Avisamos quando os resultados estiverem validados.')
    expect(clientSubtitle(validated)).toBe('A equipa de consultoria validou os resultados e o plano de ação.')
  })
})

describe('pendingQuestions', () => {
  it('groups the open assessment questions by person, most first, and ignores other tasks', () => {
    const task = (assigneeId: string, type = 'assessment-question', status: 'open' | 'done' = 'open') => ({ assigneeId, type, status })
    const names = new Map([['u-pedro', 'Pedro Almeida'], ['u-ana', null]])
    expect(pendingQuestions([task('u-ana'), task('u-pedro'), task('u-pedro'), task('u-pedro', 'assessment-question', 'done'), task('u-ana', 'other')], names))
      .toEqual([{ name: 'Pedro Almeida', count: 2 }, { name: null, count: 1 }])
    expect(pendingQuestions([task('u-gone')], names)).toEqual([{ name: null, count: 1 }])
  })
})

