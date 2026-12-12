/**
 * The client home as the prototype draws it (dashboard-reports#22): a note while the scope is unanswered, a highlight
 * card for the assessment, a "what to do next" checklist and the context under it. Pure functions over what the
 * other plugins answer, so each case is easy to test; the page only turns them into links. Paths are relative to the
 * client area (`/org/:org/<path>`). Wording follows docs/ui-text.md: the consultant is "a equipa de consultoria".
 */
import { formatDate } from '@alinha/plugin-sdk'
import { frameworkLabel } from '../compliance/compliance'
import type { AssessmentItem, HomeState } from './homeState'

/** Who still has assessment questions to answer, with how many (unknown name: null). */
export interface PendingQuestions {
  name: string | null
  count: number
}

export interface ClientFacts {
  scopeAnswered: boolean
  /** Null when the person cannot read the assessment: the steps and the card about it are left out. */
  state: HomeState | null
  /** The most recently changed assessment, for its framework. */
  latest: AssessmentItem | null
  /** Some framework has a validated assessment, even if a newer one is in progress. */
  validated: boolean
  /** How many assets are registered; null when the person cannot read them or they failed to load. */
  assets: number | null
  /** How many analysts the team has; null when the person cannot read the team or it failed to load. */
  analysts: number | null
  pending: readonly PendingQuestions[]
  /** The external-surface checks are on; null without `external-surface:read`, loading or failed. */
  surfaceActive: boolean | null
  /** Only the Designated Officer authorizes them. */
  mayActivate: boolean
  /** The checks were on and stopped (a changed domain pauses them): started, not finished. */
  surfacePaused?: boolean
}

export interface Link {
  label: string
  to: string
}

export type StepState = 'not-started' | 'in-progress' | 'done'

export const STEP_STATE_LABEL: Record<StepState, string> = {
  'not-started': 'Não iniciado',
  'in-progress': 'Em curso',
  done: 'Feito',
}

export interface ClientStep {
  id: string
  label: string
  hint?: string
  /** About how long it takes the person, in plain words ("5 min"). */
  duration: string
  /** From what the plugins already hold: nothing is asked of the person to say where they are. */
  state: StepState
  done: boolean
  action?: Link
}

export interface ClientHero {
  eyebrow: string
  title: string
  /** One line under the title. */
  detail: string
  /** The bar, only while the assessment is being answered. */
  progress: { answered: number; total: number } | null
  action: Link
  /**
   * A button only when the assessment is the current step (or it is validated); otherwise a quiet link, so the
   * checklist's current step keeps the main action, as in the prototype.
   */
  primary: boolean
}

/** The task type the assessment plugin gives to a delegated question (assessment#37). */
export const ASSESSMENT_QUESTION_TASK = 'assessment-question'

const ASSESSMENT_PATH = 'assessment'
const SUBMIT_STEP = 'submit'
const SAVED = 'o progresso fica guardado'
const TEAM = 'a equipa de consultoria'

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

const submitted = (state: HomeState | null) => state?.kind === 'waiting' || state?.kind === 'validated'

/** Every question answered, not submitted yet: what is left is the submission, not more answers (alinha#44). */
const readyToSubmit = (state: HomeState | null) =>
  state?.kind === 'in-progress' && state.progress.total > 0 && state.progress.answered >= state.progress.total

const REVIEW_AND_SUBMIT = 'Rever e submeter'

const isValidated = (facts: ClientFacts) => facts.validated || facts.state?.kind === 'validated'

const stateOf = (done: boolean, started: boolean): StepState => (done ? 'done' : started ? 'in-progress' : 'not-started')

/** Rough minutes for the person, not a promise: the questionnaire is the long one. */
const DURATION = { surface: '5 min', assets: '10 min', invite: '5 min', submit: '60 min', validation: 'sem tarefa sua' } as const

const hasAnswers = (state: HomeState | null) => state?.kind === 'in-progress' && state.progress.answered > 0

/**
 * The checklist: the external checks (value on the first day), then the prototype's order. Only the steps whose source
 * the person can read, and each can be completed. The scope is not a step: the page asks for it in a note above the
 * card. What is ongoing (risks, deadlines, tasks) is in the week's list, not here.
 */
export function clientSteps(facts: ClientFacts): ClientStep[] {
  const steps: ClientStep[] = []
  if (facts.surfaceActive !== null) {
    steps.push({
      id: 'surface',
      label: 'Ativar a verificação do site e do email',
      hint: 'Sem instalar nada: vemos o que qualquer pessoa consegue ver a partir da internet.',
      duration: DURATION.surface,
      state: stateOf(facts.surfaceActive, facts.surfacePaused === true),
      done: facts.surfaceActive,
      action: { label: facts.mayActivate ? 'Ativar' : 'Ver', to: 'integrations/external-surface' },
    })
  }
  if (facts.assets !== null) {
    steps.push({
      id: 'assets',
      label: 'Registar os ativos que conhece',
      hint: 'Programas e serviços do dia a dia: ERP, e-mail, portáteis.',
      duration: DURATION.assets,
      state: stateOf(facts.assets > 0, false),
      done: facts.assets > 0,
      action: { label: 'Adicionar ativo', to: 'assets?new=1' },
    })
  }
  if (facts.analysts !== null) {
    steps.push({
      id: 'invite',
      label: 'Convidar o técnico de informática',
      hint: 'Quem trata dos servidores e da rede. Recebe um convite por e-mail e só vê o que lhe pedir.',
      duration: DURATION.invite,
      state: stateOf(facts.analysts > 0, false),
      done: facts.analysts > 0,
      action: { label: 'Convidar', to: 'team' },
    })
  }
  if (facts.state) {
    steps.push(
      {
        id: SUBMIT_STEP,
        label: 'Terminar e submeter a avaliação',
        hint: `O questionário de maturidade · ${frameworkLabel(facts.latest?.framework ?? 'nis2-qnrcs')}.`,
        duration: DURATION.submit,
        state: stateOf(submitted(facts.state), hasAnswers(facts.state)),
        done: submitted(facts.state),
        action: { label: readyToSubmit(facts.state) ? REVIEW_AND_SUBMIT : 'Continuar', to: ASSESSMENT_PATH },
      },
      {
        id: 'validation',
        label: 'A equipa de consultoria valida os resultados, o plano de ação e os riscos',
        hint: 'Não precisa de fazer nada: é avisado quando terminar.',
        duration: DURATION.validation,
        state: stateOf(isValidated(facts), facts.state.kind === 'waiting'),
        done: isValidated(facts),
      },
    )
  }
  return steps
}

/** The highlight card about the assessment; null when the person cannot read it. */
export function clientHero(facts: ClientFacts): ClientHero | null {
  const { state } = facts
  if (!state) return null
  const eyebrow = `Avaliação de maturidade · ${frameworkLabel(facts.latest?.framework ?? 'nis2-qnrcs')}`
  const primary = clientSteps(facts).find((s) => !s.done)?.id === SUBMIT_STEP
  switch (state.kind) {
    case 'scope':
    case 'start':
      return {
        eyebrow,
        title: 'Avaliação por começar',
        detail: `Ainda sem respostas · ${SAVED}`,
        progress: null,
        action: { label: primary ? 'Começar avaliação' : 'Ver a avaliação', to: ASSESSMENT_PATH },
        primary,
      }
    case 'in-progress': {
      const { answered, total } = state.progress
      if (readyToSubmit(state)) {
        return {
          eyebrow,
          title: 'Todas as perguntas respondidas',
          detail: `Falta submeter a avaliação · depois ${TEAM} revê os resultados`,
          progress: state.progress,
          action: { label: REVIEW_AND_SUBMIT, to: ASSESSMENT_PATH },
          primary,
        }
      }
      const notStarted = answered === 0
      const assigned = facts.pending.map((p) =>
        `${plural(p.count, 'pergunta atribuída', 'perguntas atribuídas')} a ${p.name ?? 'um analista'}`)
      return {
        eyebrow,
        title: notStarted ? 'Avaliação por começar' : `${answered} de ${total} perguntas respondidas`,
        detail: notStarted && assigned.length === 0 ? `Ainda sem respostas · ${SAVED}` : [...assigned, SAVED].join(' · '),
        progress: state.progress,
        action: { label: notStarted ? (primary ? 'Começar avaliação' : 'Ver a avaliação') : 'Continuar avaliação', to: ASSESSMENT_PATH },
        primary,
      }
    }
    case 'waiting':
      return {
        eyebrow,
        title: 'Submetida para validação',
        detail: `Submetida a ${formatDate(state.updatedAt)} · ${TEAM} está a rever`,
        progress: null,
        action: { label: 'Ver avaliação', to: ASSESSMENT_PATH },
        primary,
      }
    case 'validated':
      return {
        eyebrow,
        title: 'Resultados e plano de ação validados',
        detail: `Validados a ${formatDate(state.updatedAt)} pela equipa de consultoria`,
        progress: null,
        action: { label: 'Ver resultados', to: 'assessment/results' },
        primary: true,
      }
  }
}

/** The line under the greeting. */
export function clientSubtitle(state: HomeState | null): string {
  switch (state?.kind) {
    case undefined:
      return 'O ponto de situação da sua organização.'
    case 'scope':
    case 'start':
      return 'Pode começar pela avaliação quando quiser.'
    case 'in-progress':
      return readyToSubmit(state) ? 'Respondeu a todas as perguntas: falta submeter a avaliação.' : 'Pode terminar a avaliação quando quiser.'
    case 'waiting':
      return 'A avaliação foi submetida. Avisamos quando os resultados estiverem validados.'
    case 'validated':
      return 'A equipa de consultoria validou os resultados e o plano de ação.'
  }
}

/** The open assessment questions, grouped by assignee, most first. A name not in [names] is unknown (null). */
export function pendingQuestions(
  tasks: readonly { assigneeId: string; type: string; status: string }[],
  names: ReadonlyMap<string, string | null>,
): PendingQuestions[] {
  const counts = tasks
    .filter((t) => t.type === ASSESSMENT_QUESTION_TASK && t.status === 'open')
    .reduce((acc, t) => acc.set(t.assigneeId, (acc.get(t.assigneeId) ?? 0) + 1), new Map<string, number>())
  return [...counts]
    .map(([id, count]) => ({ name: names.get(id) ?? null, count }))
    .sort((a, b) => b.count - a.count)
}
