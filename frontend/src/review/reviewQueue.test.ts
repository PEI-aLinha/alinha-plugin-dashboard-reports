import { describe, expect, it } from 'vitest'
import type { PortfolioClientSummaryDto } from '@alinha/api-client'
import {
  buildReviewRows, clientsWithPendingValidation, countAnswers, frameworkName, waitingAssessment,
  type ReviewAssessmentDetail, type ReviewAssessmentSummary,
} from './reviewQueue'

const ACME = { id: 't-acme', slug: 'acme', name: 'Acme, Lda.' }
const BETA = { id: 't-beta', slug: 'beta', name: 'Beta, S.A.' }
const GAMA = { id: 't-gama', slug: 'gama espaço', name: 'Gama, Lda.' }

const summary = (tenantId: string, pendingValidations: number): PortfolioClientSummaryDto =>
  ({ tenantId, coverage: 0.5, openGaps: 1, pendingValidations, overdueActions: 0, lastAssessedAt: null })

const assessment = (id: string, status: ReviewAssessmentSummary['status'], updatedAt: string, framework = 'nis2-qnrcs'): ReviewAssessmentSummary =>
  ({ id, framework, catalogueVersion: 1, status, progress: { answered: 1, total: 1 }, createdAt: '2026-11-01T10:00:00Z', updatedAt })

describe('clientsWithPendingValidation', () => {
  it('keeps only the clients the summary says have a pending validation, in the session order', () => {
    const clients = clientsWithPendingValidation([ACME, BETA, GAMA], [summary(GAMA.id, 2), summary(ACME.id, 0), summary(BETA.id, 1), summary('t-unknown', 3)])

    expect(clients).toEqual([BETA, GAMA])
  })

  it('reads none when the summary is missing', () => {
    expect(clientsWithPendingValidation([ACME], [])).toEqual([])
  })
})

describe('waitingAssessment', () => {
  it('takes the newest evaluated assessment of a supported framework', () => {
    const items = [
      assessment('draft', 'draft', '2026-12-05T10:00:00Z'),
      assessment('other', 'evaluated', '2026-12-04T10:00:00Z', 'soc-cmm'),
      assessment('newest', 'evaluated', '2026-12-03T10:00:00Z'),
      assessment('older', 'evaluated', '2026-11-03T10:00:00Z'),
    ]

    expect(waitingAssessment(items, ['nis2-qnrcs'])?.id).toBe('newest')
  })

  it('is null when nothing waits, even with a validated one', () => {
    expect(waitingAssessment([assessment('v', 'validated', '2026-12-03T10:00:00Z')], ['nis2-qnrcs'])).toBeNull()
  })
})

describe('countAnswers', () => {
  const question = (answer: string | null, evidence: number | null) => ({
    id: 'q', text: '', explanation: '', example: '', options: ['yes', 'no'], answer, answeredAt: null, version: 1,
    verification: evidence === null ? null : { status: 'verified', conflict: false, evidence: Array.from({ length: evidence }, () => ({ provider: 'p', outcome: 'satisfied', strength: 'technically-verified', collectedAt: '2026-12-01T10:00:00Z' })) },
  })
  const detail = (controls: Array<ReturnType<typeof question>[]>) =>
    ({ controls: controls.map((questions) => ({ id: 'c', title: '', questions })) }) as unknown as ReviewAssessmentDetail

  it('counts unsure answers and questions with no evidence across every control', () => {
    const counts = countAnswers(detail([[question('unknown', null), question('yes', 1)], [question('unknown', 0), question('no', null)]]))

    expect(counts).toEqual({ uncertain: 2, withoutEvidence: 3 })
  })

  it('counts nothing for an assessment without questions', () => {
    expect(countAnswers(detail([]))).toEqual({ uncertain: 0, withoutEvidence: 0 })
  })
})

describe('buildReviewRows', () => {
  it('orders the oldest first, then by client name, and links the client review page', () => {
    const waiting = new Map([
      [ACME.id, assessment('a', 'evaluated', '2026-12-10T10:00:00Z')],
      [BETA.id, assessment('b', 'evaluated', '2026-12-01T10:00:00Z')],
      [GAMA.id, assessment('g', 'evaluated', '2026-12-10T10:00:00Z')],
    ])

    const rows = buildReviewRows([GAMA, ACME, BETA], waiting, '2026-12-12')

    expect(rows.map((r) => r.client)).toEqual(['Beta, S.A.', 'Acme, Lda.', 'Gama, Lda.'])
    expect(rows.map((r) => r.days)).toEqual([11, 2, 2])
    expect(rows[2].to).toBe('/portfolio/gama%20espa%C3%A7o/assessment/review')
  })

  it('skips a client with nothing waiting', () => {
    expect(buildReviewRows([ACME, BETA], new Map([[BETA.id, assessment('b', 'evaluated', '2026-12-01T10:00:00Z')]]), '2026-12-12').map((r) => r.tenantId)).toEqual([BETA.id])
  })
})

describe('frameworkName', () => {
  it('names the known frameworks and falls back to the id', () => {
    expect(frameworkName('nis2-qnrcs')).toBe('NIS2 (QNRCS)')
    expect(frameworkName('x')).toBe('x')
  })
})
