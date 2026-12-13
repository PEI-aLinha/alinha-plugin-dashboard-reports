/**
 * "O que fazer esta semana": the next actions, by fixed rules over what the plugins' APIs answer (no AI, no score).
 * Pure functions: each source is already filtered by the person's permissions when it gets here (not granted, not
 * there yet or not readable is empty), and nothing is a compliance verdict (RNF05). The order is the order of the
 * rules below. `to` is relative to the area (`/org/:org/`, `/portfolio/:org/`), absolute in the portfolio.
 */
import { formatDate } from '@alinha/plugin-sdk'
import type { components } from '@alinha/api-client'
import { frameworkLabel } from '../compliance/compliance'
import type { FailedChecks } from '../home/checks'
import type { AssessmentItem } from '../home/homeState'

type Schemas = components['schemas']
export type WeekTask = Pick<Schemas['Task'], 'id' | 'title' | 'dueDate' | 'status'> & Partial<Pick<Schemas['Task'], 'assigneeId'>>
export type WeekRisk = Pick<Schemas['Risk'], 'level' | 'status' | 'reviewOverdue'> & Partial<Pick<Schemas['Risk'], 'ownerId' | 'nextReviewAt'>>
/** `dueOn` is the date in force: the organization's own when it chose one. */
export type WeekDeadline = Pick<Schemas['RoadmapAction'], 'title' | 'dueOn' | 'status' | 'assigneeId'>

/** Who the person is and the names of the organization's members, to say who owns each item. */
export interface People {
  /** The signed-in person's id. */
  me: string | null
  names: ReadonlyMap<string, string | null>
}

const YOU = 'Você'
const SEVERAL = 'Vários responsáveis'
const UNKNOWN_MEMBER = 'Um membro da equipa'
/** Where to assign something that has no owner and no page of its own. */
const TEAM_PATH = 'team'

/** The owner's name for the list; null when there is none ("Sem responsável"). */
export function ownerLabel(id: string | null | undefined, people?: People): string | null {
  if (!id) return null
  if (id === people?.me) return YOU
  return people?.names.get(id) ?? UNKNOWN_MEMBER
}

const earliest = (dates: readonly (string | null | undefined)[]): string | null =>
  dates.filter((d): d is string => !!d).sort((a, b) => a.localeCompare(b))[0] ?? null

/** One owner when they all share it, [SEVERAL] when they differ, null when none has one. */
function sharedOwner(ids: readonly (string | null | undefined)[], people?: People): string | null {
  const distinct = new Set(ids.filter((id): id is string => !!id))
  if (distinct.size === 0) return null
  return distinct.size === 1 && ids.every((id) => !!id) ? ownerLabel([...distinct][0], people) : SEVERAL
}

export interface WeekAction {
  id: string
  title: string
  /** Why it is on the list. */
  why: string
  /** The link's text. */
  label: string
  to: string
  /** Who has to do it; null is "Sem responsável". */
  owner: string | null
  /** The deadline (`yyyy-MM-dd` or a date-time); null is "Sem data". */
  dueOn: string | null
  /** Where an owner is chosen, offered when there is none. Same kind of path as [to]. */
  assignTo: string
}

export interface ClientWeekFacts {
  /** `yyyy-MM-dd` in Portugal. */
  today: string
  may: { answerScope: boolean; start: boolean; answer: boolean; submit: boolean }
  /** Null while unknown. */
  scopeAnswered: boolean | null
  /** Null when the person cannot read them. */
  assessments: readonly AssessmentItem[] | null
  /** Actions of validated roadmaps only. */
  overdueActions: readonly WeekDeadline[]
  myTasks: readonly WeekTask[]
  teamTasks: readonly WeekTask[]
  /** Empty before validation: the register is closed to the client until then. */
  risks: readonly WeekRisk[]
  failedChecks: readonly FailedChecks[]
  people?: People
}

export interface ConsultantWeekFacts {
  today: string
  may: { review: boolean; editRisks: boolean }
  assessments: readonly AssessmentItem[] | null
  overdueActions: readonly WeekDeadline[]
  risks: readonly WeekRisk[]
  failedChecks: readonly FailedChecks[]
  people?: People
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

const NAMED_CHECKS = 2

function overdueActions(actions: readonly WeekDeadline[], today: string, people?: People): WeekAction[] {
  const late = actions
    .filter((a): a is WeekDeadline & { dueOn: string } => a.status !== 'done' && a.dueOn !== null && a.dueOn < today)
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn))
  const oldest = late[0]
  if (!oldest) return []
  return [{
    id: 'overdue-actions',
    title: `${plural(late.length, 'ação do plano', 'ações do plano')} com o prazo ultrapassado`,
    why: `A mais antiga é «${oldest.title}», com prazo a ${formatDate(oldest.dueOn)}.`,
    label: 'Ver plano',
    to: 'assessment/roadmap',
    owner: ownerLabel(oldest.assigneeId, people),
    dueOn: oldest.dueOn,
    assignTo: 'assessment/roadmap',
  }]
}

const CHECK_PLACE: Record<FailedChecks['source'], string> = {
  'external-surface': 'no site e no email',
  'code-repository': 'no repositório de código',
}

function failedChecks(checks: readonly FailedChecks[]): WeekAction[] {
  return checks.map(({ source, labels, count }) => {
    const rest = labels.length - NAMED_CHECKS
    return {
      id: `checks-${source}`,
      title: `Corrigir ${plural(count, 'falha', 'falhas')} ${CHECK_PLACE[source]}`,
      why: `Falharam: ${labels.slice(0, NAMED_CHECKS).join(', ')}${rest > 0 ? ` e mais ${rest}` : ''}.`,
      label: 'Ver falhas',
      to: `integrations/${source}`,
      // The checks have no owner or date of their own: the team page is where it is handed to someone.
      owner: null,
      dueOn: null,
      assignTo: TEAM_PATH,
    }
  })
}

function scope(facts: ClientWeekFacts): WeekAction[] {
  if (facts.scopeAnswered !== false || !facts.may.answerScope) return []
  return [{
    id: 'scope',
    title: 'Responder às perguntas de âmbito',
    why: 'Sem elas não se sabe que leis se aplicam à empresa.',
    label: 'Responder',
    to: 'organization/scope',
    owner: YOU,
    dueOn: null,
    assignTo: TEAM_PATH,
  }]
}

/** What is left to do on each framework's assessment; nothing once it is submitted. */
function unfinished({ scopeAnswered, assessments, may }: ClientWeekFacts): WeekAction[] {
  if (!scopeAnswered || !assessments) return []
  if (assessments.length === 0) {
    return may.start
      ? [{ id: 'start', title: 'Começar a avaliação', why: 'Sem ela não há resultados nem plano de ação.', label: 'Começar', to: 'assessment', owner: YOU, dueOn: null, assignTo: TEAM_PATH }]
      : []
  }
  return assessments.filter((a) => a.status === 'draft' && a.progress.total > 0).flatMap((a): WeekAction[] => {
    const { answered, total } = a.progress
    const missing = total - answered
    const framework = frameworkLabel(a.framework)
    const base = { id: `assessment-${a.framework}`, to: 'assessment', owner: YOU, dueOn: null, assignTo: TEAM_PATH }
    if (missing > 0) {
      return may.answer
        ? [{
            ...base,
            title: missing === 1 ? 'Responder à pergunta que falta' : `Responder às ${missing} perguntas que faltam`,
            why: `${framework}: ${answered} de ${total} respondidas. Só depois pode submeter.`,
            label: 'Continuar',
          }]
        : []
    }
    return may.submit
      ? [{ ...base, title: 'Submeter a avaliação', why: `${framework}: respondeu a tudo. Falta submeter para a consultoria rever.`, label: 'Submeter' }]
      : []
  })
}

interface TaskRule {
  id: string
  tasks: readonly WeekTask[]
  title: (n: number) => string
  label: string
  to: string
  /** The viewer's own tasks are theirs; a team's go by the first one's assignee. */
  owner: (first: WeekTask) => string | null
}

function taskAction({ id, tasks, title, label, to, owner }: TaskRule): WeekAction[] {
  const [first] = [...tasks].sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'))
  if (!first) return []
  const due = first.dueDate ? `, prazo a ${formatDate(first.dueDate)}` : ''
  return [{ id, title: title(tasks.length), why: `${tasks.length === 1 ? '' : 'A primeira: '}«${first.title}»${due}.`, label, to, owner: owner(first), dueOn: first.dueDate, assignTo: TEAM_PATH }]
}

function tasks({ myTasks, teamTasks, today, people }: ClientWeekFacts) {
  const open = (list: readonly WeekTask[]) => list.filter((t) => t.status === 'open')
  const late = (t: WeekTask) => t.dueDate !== null && t.dueDate < today
  const mine = new Set(myTasks.map((t) => t.id))
  return {
    mineLate: taskAction({
      id: 'my-overdue-tasks',
      tasks: open(myTasks).filter(late),
      title: (n) => `Fazer ${plural(n, 'tarefa', 'tarefas')} com o prazo ultrapassado`,
      label: 'Ver tarefas',
      to: 'tasks',
      owner: () => YOU,
    }),
    teamLate: taskAction({
      id: 'team-overdue-tasks',
      tasks: open(teamTasks).filter((t) => late(t) && !mine.has(t.id)),
      title: (n) => `${plural(n, 'tarefa', 'tarefas')} da equipa com o prazo ultrapassado`,
      label: 'Ver equipa',
      to: 'team',
      owner: (first) => ownerLabel(first.assigneeId, people),
    }),
    mineOpen: taskAction({
      id: 'my-open-tasks',
      tasks: open(myTasks).filter((t) => !late(t)),
      title: (n) => `Fazer ${plural(n, 'tarefa', 'tarefas')} que tem por fazer`,
      label: 'Abrir tarefas',
      to: 'tasks',
      owner: () => YOU,
    }),
  }
}

const highRisks = (n: number) => plural(n, 'risco alto', 'riscos altos')

function openHighRisks(risks: readonly WeekRisk[], people?: People): WeekAction[] {
  const open = risks.filter((r) => r.level === 'high' && (r.status === 'open' || r.status === 'in_treatment'))
  if (open.length === 0) return []
  const undecided = open.filter((r) => r.status === 'open').length
  return [{
    id: 'high-risks',
    title: `Acompanhar ${highRisks(open.length)} em aberto`,
    why: undecided > 0
      ? `${undecided} ainda sem tratamento decidido. Fale com a equipa de consultoria.`
      : 'O tratamento está decidido: acompanhe as ações até ficar resolvido.',
    label: 'Ver riscos',
    to: 'risks',
    owner: sharedOwner(open.map((r) => r.ownerId), people),
    dueOn: earliest(open.map((r) => r.nextReviewAt)),
    assignTo: 'risks',
  }]
}

export function clientActions(facts: ClientWeekFacts): WeekAction[] {
  const { mineLate, teamLate, mineOpen } = tasks(facts)
  return [
    ...scope(facts),
    ...unfinished(facts),
    ...overdueActions(facts.overdueActions, facts.today, facts.people),
    ...mineLate,
    ...teamLate,
    ...failedChecks(facts.failedChecks),
    ...openHighRisks(facts.risks, facts.people),
    ...mineOpen,
  ]
}

function validations({ assessments, may }: ConsultantWeekFacts): WeekAction[] {
  if (!may.review) return []
  return (assessments ?? []).filter((a) => a.status === 'submitted' || a.status === 'evaluated').map((a) => ({
    id: `validate-${a.framework}`,
    title: 'Validar a avaliação submetida',
    why: `${frameworkLabel(a.framework)}, submetida a ${formatDate(a.updatedAt)}. O cliente só vê os resultados depois de validar.`,
    label: 'Validar',
    to: 'assessment/review',
    owner: YOU,
    dueOn: null,
    assignTo: TEAM_PATH,
  }))
}

export function consultantActions(facts: ConsultantWeekFacts): WeekAction[] {
  const { may } = facts
  const undecidedRisks = may.editRisks ? facts.risks.filter((r) => r.level === 'high' && r.status === 'open') : []
  const reviewRisks = may.editRisks ? facts.risks.filter((r) => r.reviewOverdue) : []
  const undecided = undecidedRisks.length
  const toReview = reviewRisks.length
  return [
    ...validations(facts),
    ...overdueActions(facts.overdueActions, facts.today, facts.people),
    ...(undecided > 0
      ? [{
          id: 'undecided-risks',
          title: `Decidir o tratamento de ${highRisks(undecided)}`,
          why: 'São os riscos mais graves e ainda não têm tratamento decidido.',
          label: 'Decidir',
          to: 'risks',
          owner: sharedOwner(undecidedRisks.map((r) => r.ownerId), facts.people),
          dueOn: earliest(undecidedRisks.map((r) => r.nextReviewAt)),
          assignTo: 'risks',
        }]
      : []),
    ...failedChecks(facts.failedChecks),
    ...(toReview > 0
      ? [{
          id: 'late-reviews',
          title: `Rever ${plural(toReview, 'risco', 'riscos')} com a revisão em atraso`,
          why: 'A data marcada para voltar a avaliar já passou.',
          label: 'Rever riscos',
          to: 'risks',
          owner: sharedOwner(reviewRisks.map((r) => r.ownerId), facts.people),
          dueOn: earliest(reviewRisks.map((r) => r.nextReviewAt)),
          assignTo: 'risks',
        }]
      : []),
  ]
}
