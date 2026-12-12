import { describe, expect, it } from 'vitest'
import { clientActions, consultantActions, type ClientWeekFacts, type ConsultantWeekFacts } from './weekActions'
import type { AssessmentItem } from '../home/homeState'

const TODAY = '2026-12-11'

const assessment = (status: AssessmentItem['status'], answered = 4, framework = 'nis2-qnrcs'): AssessmentItem => ({
  id: `a-${framework}`, framework, status, progress: { answered, total: 10 }, updatedAt: '2026-11-25T10:00:00Z',
})

const NOTHING: ClientWeekFacts = {
  today: TODAY,
  may: { answerScope: true, start: true, answer: true, submit: true },
  scopeAnswered: true,
  assessments: null,
  overdueActions: [],
  myTasks: [],
  teamTasks: [],
  risks: [],
  failedChecks: [],
}

const client = (facts: Partial<ClientWeekFacts>) => clientActions({ ...NOTHING, ...facts })
const ids = (actions: { id: string }[]) => actions.map((a) => a.id)

const task = (id: string, dueDate: string | null, status: 'open' | 'done' = 'open') => ({ id, title: `Tarefa ${id}`, dueDate, status })
const risk = (level: 'high' | 'low', status: 'open' | 'in_treatment' | 'treated' | 'accepted', reviewOverdue = false) => ({
  level, status, reviewOverdue,
})

describe('clientActions', () => {
  it('says nothing when there is nothing to do, or nothing is known', () => {
    expect(client({})).toEqual([])
  })

  it('asks for the scope first, only to who may answer it', () => {
    expect(client({ scopeAnswered: false, assessments: [] })).toMatchObject([{ id: 'scope', to: 'organization/scope' }])
    expect(client({ scopeAnswered: false, assessments: [], may: { ...NOTHING.may, answerScope: false } })).toEqual([])
  })

  it('asks to start, to answer or to submit the assessment, as far as the role goes', () => {
    expect(client({ assessments: [] })).toMatchObject([{ id: 'start', to: 'assessment' }])
    expect(client({ assessments: [assessment('draft', 4)] })).toMatchObject([
      { title: 'Responder às 6 perguntas que faltam', why: 'NIS2 (QNRCS): 4 de 10 respondidas. Só depois pode submeter.' },
    ])
    expect(client({ assessments: [assessment('draft', 9)] })[0]?.title).toBe('Responder à pergunta que falta')
    expect(client({ assessments: [assessment('draft', 10)] })).toMatchObject([{ title: 'Submeter a avaliação', to: 'assessment' }])
    expect(client({ assessments: [assessment('draft', 10)], may: { ...NOTHING.may, submit: false } })).toEqual([])
    expect(client({ assessments: [], may: { ...NOTHING.may, start: false } })).toEqual([])
  })

  it('gives the client nothing to do about a submitted or validated assessment', () => {
    expect(client({ assessments: [assessment('evaluated'), assessment('validated', 10, 'soc-cmm')] })).toEqual([])
  })

  it('counts only actions past their deadline, naming the oldest', () => {
    const overdueActions = [
      { title: 'Ativar MFA', dueOn: '2026-12-01' },
      { title: 'Fazer cópias', dueOn: '2026-11-01' },
      { title: 'Futura', dueOn: TODAY },
      { title: 'Sem prazo', dueOn: null },
    ]
    expect(client({ overdueActions })).toMatchObject([{
      title: '2 ações do plano com o prazo ultrapassado',
      why: 'A mais antiga é «Fazer cópias», com prazo a 01/11/2026.',
      to: 'assessment/roadmap',
    }])
  })

  it('an action already done is never late, for the client or the consultant', () => {
    const overdueActions = [
      { title: 'Feita', dueOn: '2026-11-01', status: 'done' as const },
      { title: 'Em curso', dueOn: '2026-12-01', status: 'in-progress' as const },
    ]
    const late = { title: '1 ação do plano com o prazo ultrapassado', why: 'A mais antiga é «Em curso», com prazo a 01/12/2026.' }
    expect(client({ overdueActions })).toMatchObject([late])
    expect(consultant({ overdueActions })).toMatchObject([late])
    expect(client({ overdueActions: [overdueActions[0]!] })).toEqual([])
  })

  it('splits my tasks into overdue and open, and points at the team for the others that are late', () => {
    const mine = [task('m1', '2026-12-01'), task('m2', null), task('m3', '2026-12-20'), task('m4', '2026-12-01', 'done')]
    const team = [...mine, task('t1', '2026-12-02'), task('t2', '2026-12-30')]
    expect(client({ myTasks: mine, teamTasks: team }).map((a) => [a.id, a.title, a.to])).toEqual([
      ['my-overdue-tasks', 'Fazer 1 tarefa com o prazo ultrapassado', 'tasks'],
      ['team-overdue-tasks', '1 tarefa da equipa com o prazo ultrapassado', 'team'],
      ['my-open-tasks', 'Fazer 2 tarefas que tem por fazer', 'tasks'],
    ])
  })

  it('lists the high risks still open, saying how many have no treatment', () => {
    const risks = [risk('high', 'open'), risk('high', 'in_treatment'), risk('high', 'accepted'), risk('low', 'open')]
    expect(client({ risks })).toMatchObject([{
      title: 'Acompanhar 2 riscos altos em aberto', why: '1 ainda sem tratamento decidido. Fale com a equipa de consultoria.', to: 'risks',
    }])
    expect(client({ risks: [risk('high', 'in_treatment')] })[0]?.why).toBe('O tratamento está decidido: acompanhe as ações até ficar resolvido.')
  })

  it('names the failed checks of each integration', () => {
    const failedChecks = [
      { source: 'external-surface' as const, labels: ['Certificado do site válido', 'SPF', 'DMARC'], count: 4 },
      { source: 'code-repository' as const, labels: ['Ramo principal protegido'], count: 1 },
    ]
    expect(client({ failedChecks }).map((a) => [a.title, a.why, a.to])).toEqual([
      ['Corrigir 4 falhas no site e no email', 'Falharam: Certificado do site válido, SPF e mais 1.', 'integrations/external-surface'],
      ['Corrigir 1 falha no repositório de código', 'Falharam: Ramo principal protegido.', 'integrations/code-repository'],
    ])
  })

  it('puts them in a fixed order of urgency', () => {
    expect(ids(client({
      failedChecks: [{ source: 'external-surface', labels: ['SPF'], count: 1 }],
      risks: [risk('high', 'open')],
      myTasks: [task('m1', '2026-12-01'), task('m2', null)],
      overdueActions: [{ title: 'x', dueOn: '2026-11-01' }],
      assessments: [assessment('draft')],
    }))).toEqual(['assessment-nis2-qnrcs', 'overdue-actions', 'my-overdue-tasks', 'checks-external-surface', 'high-risks', 'my-open-tasks'])
  })
})

const consultant = (facts: Partial<ConsultantWeekFacts>) => consultantActions({
  today: TODAY, may: { review: true, editRisks: true }, assessments: null, overdueActions: [], risks: [], failedChecks: [], ...facts,
})

describe('consultantActions', () => {
  it('asks to validate each submitted assessment, only to who reviews', () => {
    const assessments = [assessment('submitted'), assessment('evaluated', 10, 'soc-cmm'), assessment('draft', 1, 'x')]
    expect(consultant({ assessments }).map((a) => [a.id, a.to])).toEqual([
      ['validate-nis2-qnrcs', 'assessment/review'], ['validate-soc-cmm', 'assessment/review'],
    ])
    expect(consultant({ assessments })[0]?.why).toBe('NIS2 (QNRCS), submetida a 25/11/2026. O cliente só vê os resultados depois de validar.')
    expect(consultant({ assessments, may: { review: false, editRisks: true } })).toEqual([])
  })

  it('lists high risks without treatment and late reviews, then failed checks', () => {
    expect(consultant({
      risks: [risk('high', 'open'), risk('high', 'in_treatment'), risk('low', 'open', true)],
      failedChecks: [{ source: 'external-surface', labels: ['SPF'], count: 1 }],
      overdueActions: [{ title: 'x', dueOn: '2026-11-01' }],
    }).map((a) => a.title)).toEqual([
      '1 ação do plano com o prazo ultrapassado',
      'Decidir o tratamento de 1 risco alto',
      'Corrigir 1 falha no site e no email',
      'Rever 1 risco com a revisão em atraso',
    ])
  })
})
