import type { components } from '@alinha/api-client'
import { ApiError, useApiQuery, useHost } from '@alinha/plugin-sdk'
import { anyValidated, homeState, latestAssessment, type AssessmentItem, type HomeState, type ScopeSummary } from './homeState'

type OrganizationScopeDto = components['schemas']['OrganizationScope']

/** Before the organization registers, the scope answers 404 with this code: nothing is answered yet. */
const NOT_REGISTERED = 'ORGANIZATION_NOT_REGISTERED'

export interface HomeData {
  isPending: boolean
  error: unknown
  refetch: () => void
  scope: ScopeSummary | null
  /** Null when the person cannot read the assessment (e.g. an analyst): the home then skips that step. */
  state: HomeState | null
  /** Some framework has a validated assessment, even if a newer one is in progress (the dashboard, #4). */
  validated: boolean
  /** The most recently changed assessment, null when there is none or it cannot be read. */
  latest: AssessmentItem | null
  /** Every assessment, one or more per framework; null when they cannot be read. */
  assessments: AssessmentItem[] | null
}

/** The contract's largest page of assessments. */
const ASSESSMENTS_PAGE = 100

/**
 * The scope and the assessments of the current organization, from the organization and assessment plugins' APIs
 * (dashboard-reports#22). The tenant comes from the host, so the same hook serves the client home and the
 * consultant's overview of one client.
 */
export function useHomeData(): HomeData {
  const { can } = useHost()
  const canReadAssessment = can('assessment', 'read')
  const scope = useApiQuery<OrganizationScopeDto>(['dashboard-reports', 'home', 'scope'], '/organization/scope')
  const assessments = useApiQuery<{ items: AssessmentItem[] }>(
    ['dashboard-reports', 'home', 'assessments'],
    // The largest page: an organization has a handful of assessments (one open per framework), far under 100.
    `/assessment/assessments?page=0&pageSize=${ASSESSMENTS_PAGE}`,
    { enabled: canReadAssessment },
  )

  const notRegistered = scope.error instanceof ApiError && scope.error.problem?.code === NOT_REGISTERED
  const summary: ScopeSummary | null = notRegistered
    ? { answered: false, nis2: null }
    : scope.data
      ? { answered: scope.data.answers !== null, nis2: scope.data.nis2, actDate: scope.data.qualification?.actDate ?? null }
      : null
  const error = (notRegistered ? null : scope.error) ?? assessments.error
  const isPending = (!notRegistered && scope.isPending) || (canReadAssessment && assessments.isPending)

  return {
    isPending: isPending && !error,
    error,
    refetch: () => {
      void scope.refetch()
      if (canReadAssessment) void assessments.refetch()
    },
    scope: summary,
    state: summary && canReadAssessment && assessments.data ? homeState(summary, assessments.data.items) : null,
    validated: canReadAssessment && !!assessments.data && anyValidated(assessments.data.items),
    latest: canReadAssessment && assessments.data ? latestAssessment(assessments.data.items) : null,
    assessments: canReadAssessment && assessments.data ? assessments.data.items : null,
  }
}
