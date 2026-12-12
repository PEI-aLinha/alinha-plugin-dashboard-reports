import { useApiQuery, useHost } from '@alinha/plugin-sdk'
import { todayIso } from '../compliance/compliance'
import { notThereYet, useDeadlineActions } from '../compliance/useComplianceData'
import { failedRepositoryChecks, failedSurfaceChecks, type FailedChecks, type RepositoryEvidence } from '../home/checks'
import { RISKS_PATH, RISKS_QUERY_KEY } from '../home/ConsultantNextSteps'
import type { HomeData } from '../home/useHomeData'
import { TASKS_PATH, TASKS_QUERY_KEY } from '../home/useClientHomeData'
import { useSurface } from '../home/useSurface'
import { clientActions, consultantActions, type WeekAction, type WeekRisk, type WeekTask } from './weekActions'

export const MY_TASKS_PATH = '/organization/tasks/mine'
export const CODE_EVIDENCE_PATH = '/code-repository/evidence'
const KEY = ['dashboard-reports', 'week'] as const

export interface Week {
  actions: WeekAction[]
  isPending: boolean
  /** Some source failed: the list may be short, so it never says there is nothing to do. */
  failed: boolean
  retry: () => void
}

interface Source {
  enabled: boolean
  data: unknown
  error: unknown
  refetch: () => unknown
}

/** Not there yet (403, 404, 409) is nothing to do; any other failure is said. */
const hasFailed = (s: Source) => s.enabled && !!s.error && !notThereYet(s.error)
const isLoading = (s: Source) => s.enabled && s.data === undefined && !s.error

function week(actions: WeekAction[], sources: Source[]): Week {
  return {
    actions,
    isPending: sources.some(isLoading),
    failed: sources.some(hasFailed),
    retry: () => void sources.filter(hasFailed).forEach((s) => void s.refetch()),
  }
}

function useRead<T>(key: readonly string[], path: string, enabled: boolean) {
  const query = useApiQuery<T>(key, path, { enabled })
  return { enabled, data: query.data, error: query.error, refetch: query.refetch }
}

/** What both audiences read: late roadmap actions, the register and the failed checks, each under its permission. */
function useShared({ roadmaps, risks }: { roadmaps: boolean; risks: boolean }) {
  const { can } = useHost()
  const deadlines = useDeadlineActions(roadmaps && can('roadmap', 'read'), true)
  const register = useRead<{ items: WeekRisk[] }>(RISKS_QUERY_KEY, RISKS_PATH, risks && can('risk', 'read'))
  const surface = useSurface()
  const code = useRead<RepositoryEvidence[]>([...KEY, 'code'], CODE_EVIDENCE_PATH, can('code-repository', 'read'))

  const failedChecks = [
    failedSurfaceChecks(surface.evidence.data ?? []),
    failedRepositoryChecks(code.data ?? []),
  ].filter((c): c is FailedChecks => c !== null)
  const sources: Source[] = [
    {
      enabled: roadmaps && can('roadmap', 'read') && !deadlines.missing,
      data: deadlines.data,
      error: deadlines.isError ? new Error('roadmap') : null,
      refetch: deadlines.refetch,
    },
    register,
    { enabled: surface.enabled, data: surface.evidence.data, error: surface.evidence.error, refetch: surface.evidence.refetch },
    code,
  ]
  return {
    overdueActions: deadlines.data?.actions ?? [],
    risks: register.data?.items ?? [],
    failedChecks,
    sources,
  }
}

/** The client's week. Nothing of the results is read before the consultant validates them. */
export function useClientWeek(home: HomeData): Week {
  const { can } = useHost()
  const shared = useShared({ roadmaps: home.validated, risks: home.validated })
  const mine = useRead<WeekTask[]>([...KEY, 'my-tasks'], MY_TASKS_PATH, can('task', 'read'))
  const team = useRead<WeekTask[]>(TASKS_QUERY_KEY, TASKS_PATH, can('task', 'manage'))
  const actions = clientActions({
    today: todayIso(),
    may: {
      answerScope: can('organization', 'edit'),
      start: can('assessment', 'start'),
      answer: can('assessment', 'answer'),
      submit: can('assessment', 'submit'),
    },
    scopeAnswered: home.scope?.answered ?? null,
    assessments: home.assessments,
    myTasks: mine.data ?? [],
    teamTasks: team.data ?? [],
    overdueActions: shared.overdueActions,
    risks: shared.risks,
    failedChecks: shared.failedChecks,
  })
  return week(actions, [...shared.sources, mine, team])
}

/** The consultant's week for one client: the draft register and roadmaps are theirs to read. */
export function useConsultantWeek(home: HomeData): Week {
  const { can } = useHost()
  const shared = useShared({ roadmaps: true, risks: true })
  const actions = consultantActions({
    today: todayIso(),
    may: { review: can('assessment', 'review'), editRisks: can('risk', 'edit') },
    assessments: home.assessments,
    overdueActions: shared.overdueActions,
    risks: shared.risks,
    failedChecks: shared.failedChecks,
  })
  return week(actions, shared.sources)
}
