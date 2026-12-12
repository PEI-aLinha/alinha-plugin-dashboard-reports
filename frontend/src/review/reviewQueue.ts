/**
 * The consultant's review queue across clients: the clients whose assessment is submitted and waiting for the
 * consultant, oldest first, with what the answers say. Pure and deterministic; nothing here is a compliance verdict
 * (RNF05): the counts are facts about the answers and the evidence, for the consultant to look at.
 */
import type { components, PortfolioClientSummaryDto } from '@alinha/api-client'
import type { HostOrganization } from '@alinha/plugin-sdk'
import { ageInDays } from '../portfolio/workQueue'
import { knownValue } from '../portfolio/portfolio'

type Schemas = components['schemas']
export type ReviewAssessmentSummary = Schemas['AssessmentSummary']
export type ReviewAssessmentDetail = Schemas['AssessmentDetail']

/** The frameworks the review screen works on (the assessment plugin's own list), shown by name. */
const FRAMEWORK_NAME: Readonly<Record<string, string>> = {
  'nis2-qnrcs': 'NIS2 (QNRCS)',
  'essential-practices': 'Práticas essenciais',
}
export const frameworkName = (id: string) => FRAMEWORK_NAME[id] ?? id

/** The assessment the consultant's review page opens: `evaluated` is the one waiting for them. */
const WAITING_STATUS = 'evaluated'

/** Asked of the client's own assistant; it reads that client's assessment with its own tools and changes nothing. */
export const PRE_REVIEW_QUESTION =
  'Faz uma pré-revisão da avaliação submetida deste cliente que aguarda a minha validação: resume o que mudou ' +
  'desde a avaliação anterior, indica as respostas em que o cliente não tem certeza e as perguntas sem evidência. ' +
  'Responde com pontos curtos.'

/** The clients that may have something waiting: the ones the portfolio summary says have a pending validation. */
export function clientsWithPendingValidation(
  organizations: readonly HostOrganization[],
  items: readonly PortfolioClientSummaryDto[],
): HostOrganization[] {
  const pending = new Set(items.filter((s) => (knownValue(s, 'pendingValidations') ?? 0) > 0).map((s) => s.tenantId))
  return organizations.filter((o) => pending.has(o.id))
}

/** The newest assessment of a supported framework that waits for the consultant, or null. The list is newest first. */
export function waitingAssessment(
  items: readonly ReviewAssessmentSummary[],
  frameworks: readonly string[],
): ReviewAssessmentSummary | null {
  return items.find((a) => a.status === WAITING_STATUS && frameworks.includes(a.framework)) ?? null
}

export interface AnswerCounts {
  /** Answers of "Não sei": the client is not sure. */
  uncertain: number
  /** Questions no evidence provider says anything about. */
  withoutEvidence: number
}

/** What the answers of an assessment say, from its detail. */
export function countAnswers(detail: ReviewAssessmentDetail): AnswerCounts {
  const questions = detail.controls.flatMap((c) => c.questions)
  return {
    uncertain: questions.filter((q) => q.answer === 'unknown').length,
    withoutEvidence: questions.filter((q) => !q.verification || q.verification.evidence.length === 0).length,
  }
}

export interface ReviewRow {
  tenantId: string
  client: string
  /** Absolute path of the client's review page. */
  to: string
  assessmentId: string
  framework: string
  /** When the assessment last changed: for a submitted one, when it was submitted. */
  since: string
  /** Whole days waiting; null when the date cannot be read. */
  days: number | null
}

/** One row per client with an assessment waiting, oldest first; ties by client name and id so the order is stable. */
export function buildReviewRows(
  clients: readonly HostOrganization[],
  waiting: ReadonlyMap<string, ReviewAssessmentSummary>,
  today: string,
): ReviewRow[] {
  return clients
    .flatMap((organization): ReviewRow[] => {
      const assessment = waiting.get(organization.id)
      if (!assessment) return []
      return [{
        tenantId: organization.id,
        client: organization.name,
        to: `/portfolio/${encodeURIComponent(organization.slug)}/assessment/review`,
        assessmentId: assessment.id,
        framework: assessment.framework,
        since: assessment.updatedAt,
        days: ageInDays(assessment.updatedAt, today),
      }]
    })
    .sort((a, b) =>
      a.since.localeCompare(b.since)
      || a.client.localeCompare(b.client, 'pt')
      || a.tenantId.localeCompare(b.tenantId))
}
