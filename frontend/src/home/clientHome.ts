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

export type RiskLevel = 'low' | 'medium' | 'high'

/** The register in one line: its highest level, how many risks have it and how many are still open. */
export interface RiskSummary {
  top: RiskLevel
  topCount: number
  /** Every risk of the top level has a treatment decided. */
  topTreated: boolean
  total: number
  open: number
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
  /** Null before validation, without `risk:read` or with an empty register. */
  risks: RiskSummary | null
}

export interface Link {
  label: string
  to: string
}

export interface ClientStep {
  id: string
  label: string
  hint?: string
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

const LEVEL_WORD: Record<RiskLevel, [one: string, many: string]> = {
  high: ['risco alto', 'riscos altos'],
  medium: ['risco médio', 'riscos médios'],
  low: ['risco baixo', 'riscos baixos'],
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

const submitted = (state: HomeState | null) => state?.kind === 'waiting' || state?.kind === 'validated'

/** Every question answered, not submitted yet: what is left is the submission, not more answers (alinha#44). */
const readyToSubmit = (state: HomeState | null) =>
  state?.kind === 'in-progress' && state.progress.total > 0 && state.progress.answered >= state.progress.total

const REVIEW_AND_SUBMIT = 'Rever e submeter'

const isValidated = (facts: ClientFacts) => facts.validated || facts.state?.kind === 'validated'

function risksHint(risks: RiskSummary | null): string {
  if (!risks) return 'Comece pelos riscos altos.'
  const [one, many] = LEVEL_WORD[risks.top]
  const those = risks.topCount === 1 ? 'esse' : 'esses'
  return `${plural(risks.topCount, one, many)} ${risks.topTreated ? 'em tratamento' : 'por tratar'} · `
    + `${plural(risks.total, 'risco', 'riscos')}, ${risks.open} em aberto. Comece por ${those}.`
}

/**
 * The checklist, in the prototype's order. Only the steps whose source the person can read; the invitation goes
 * away once the team has an analyst. The scope is not a step: the page asks for it in a note above the card.
 */
export function clientSteps(facts: ClientFacts): ClientStep[] {
  const steps: ClientStep[] = []
  if (facts.assets !== null) {
    steps.push({
      id: 'assets',
      label: 'Registar os ativos que conhece',
      hint: 'Programas e serviços do dia a dia: ERP, e-mail, portáteis.',
      done: facts.assets > 0,
      action: { label: 'Adicionar ativo', to: 'assets?new=1' },
    })
  }
  if (facts.analysts === 0) {
    steps.push({
      id: 'invite',
      label: 'Convidar o técnico de informática',
      hint: 'Quem trata dos servidores e da rede. Recebe um convite por e-mail e só vê o que lhe pedir.',
      done: false,
      action: { label: 'Convidar', to: 'team' },
    })
  }
  if (facts.state) {
    steps.push(
      {
        id: SUBMIT_STEP,
        label: 'Terminar e submeter a avaliação',
        hint: `O questionário de maturidade · ${frameworkLabel(facts.latest?.framework ?? 'nis2-qnrcs')}.`,
        done: submitted(facts.state),
        action: { label: readyToSubmit(facts.state) ? REVIEW_AND_SUBMIT : 'Continuar', to: ASSESSMENT_PATH },
      },
      {
        id: 'validation',
        label: 'A equipa de consultoria valida os resultados, o plano de ação e os riscos',
        hint: 'Não precisa de fazer nada: é avisado quando terminar.',
        done: isValidated(facts),
      },
    )
  }
  steps.push({
    id: 'risks',
    label: 'Acompanhar os riscos e o plano de ação',
    hint: risksHint(facts.risks),
    done: false,
    action: isValidated(facts) ? { label: 'Ver riscos', to: 'risks' } : undefined,
  })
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

const LEVEL_ORDER: readonly RiskLevel[] = ['high', 'medium', 'low']

/**
 * The register in one line, as the prototype's last step says it. A risk without a treatment is "por tratar"; one
 * being mitigated is still open; accepted, transferred or avoided ones are closed.
 */
export function riskSummary(risks: readonly { level: RiskLevel; treatment: string | null }[]): RiskSummary | null {
  const top = LEVEL_ORDER.find((level) => risks.some((r) => r.level === level))
  if (!top) return null
  const topRisks = risks.filter((r) => r.level === top)
  return {
    top,
    topCount: topRisks.length,
    topTreated: topRisks.every((r) => r.treatment !== null),
    total: risks.length,
    open: risks.filter((r) => r.treatment === null || r.treatment === 'mitigate').length,
  }
}
