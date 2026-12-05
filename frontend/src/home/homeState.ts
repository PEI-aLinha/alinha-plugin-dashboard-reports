/**
 * Where an organization is in the scenario (dashboard-reports#22): the home pages show the matching next step.
 * Pure functions over what the organization and assessment plugins answer, so each state is easy to test.
 */

export type Nis2Classification = 'essential' | 'important' | 'not-covered' | 'to-be-assessed'
export type AssessmentStatus = 'draft' | 'submitted' | 'evaluated' | 'validated'

/** What the home needs from `GET /organization/scope`. */
export interface ScopeSummary {
  /** Whether the applicability questions were answered. */
  answered: boolean
  nis2: { classification: Nis2Classification; official: boolean } | null
}

/** What the home needs from one item of `GET /assessment/assessments`. */
export interface AssessmentItem {
  id: string
  framework: string
  status: AssessmentStatus
  progress: { answered: number; total: number }
  updatedAt: string
}

export type HomeState =
  | { kind: 'scope' }
  | { kind: 'start' }
  | { kind: 'in-progress'; assessmentId: string; progress: AssessmentItem['progress'] }
  | { kind: 'waiting'; assessmentId: string; status: AssessmentStatus; updatedAt: string }
  | { kind: 'validated'; assessmentId: string; updatedAt: string }

/** The most recently changed assessment, or null. Compared as instants: the text form varies (fractions, offsets). */
export function latestAssessment(items: readonly AssessmentItem[]): AssessmentItem | null {
  return items.reduce<AssessmentItem | null>((latest, a) => (!latest || Date.parse(a.updatedAt) > Date.parse(latest.updatedAt) ? a : latest), null)
}

/** The step the organization is at: scope first, then the latest assessment's status. */
export function homeState(scope: ScopeSummary, assessments: readonly AssessmentItem[]): HomeState {
  if (!scope.answered) return { kind: 'scope' }
  const latest = latestAssessment(assessments)
  if (!latest) return { kind: 'start' }
  switch (latest.status) {
    case 'draft':
      return { kind: 'in-progress', assessmentId: latest.id, progress: latest.progress }
    case 'submitted':
    case 'evaluated':
      return { kind: 'waiting', assessmentId: latest.id, status: latest.status, updatedAt: latest.updatedAt }
    case 'validated':
      return { kind: 'validated', assessmentId: latest.id, updatedAt: latest.updatedAt }
  }
}

export const NIS2_LABEL: Record<Nis2Classification, string> = {
  essential: 'Entidade essencial',
  important: 'Entidade importante',
  'not-covered': 'Fora do âmbito da NIS2',
  'to-be-assessed': 'Por determinar',
}
