import { Link } from 'react-router'
import { useQueries } from '@tanstack/react-query'
import { ClipboardCheck } from 'lucide-react'
import type { PortfolioSummaryDto } from '@alinha/api-client'
import { ApiError, errorMessage, formatDate, useApiQuery, useHost, useInlineAssistant, withTenant } from '@alinha/plugin-sdk'
import { buttonClass, Card, EmptyState, ErrorState, InlineAi, Note, PageHeader, Pager, SkeletonRows, usePaged, usePaneMode } from '@alinha/ui'
import { todayIso } from '../compliance/compliance'
import {
  buildReviewRows, clientsWithPendingValidation, countAnswers, frameworkName, PRE_REVIEW_QUESTION, waitingAssessment,
  type ReviewAssessmentDetail, type ReviewRow,
} from './reviewQueue'

const PAGE_SIZE = 10
const ASSESSMENTS = '/assessment/assessments'
/** The assessment plugin's own frameworks (its `ASSESSMENT_FRAMEWORKS`): the plugins may not import each other. */
const FRAMEWORKS: readonly string[] = ['nis2-qnrcs', 'essential-practices']

const header = <PageHeader title="Fila de revisão" subtitle="As avaliações submetidas que esperam pela sua validação, as mais antigas primeiro." />

const waitingText = (days: number | null) => (days === null ? '' : days === 0 ? 'hoje' : days === 1 ? 'há 1 dia' : `há ${days} dias`)

/**
 * "Fila de revisão" (portfolio area): the submitted assessments waiting for the consultant across their clients.
 * The portfolio summary says which clients have one; each of those is read through its own tenant-scoped assessment
 * list (one call per client with a pending validation), and only the clients on the page shown are read in detail.
 * The tenant of every call is one of the session's organizations (never taken from the page or the data).
 */
export function ReviewQueuePage() {
  const { organizations = [], api } = useHost()
  const summary = useApiQuery<PortfolioSummaryDto>(['dashboard-reports', 'portfolio'], '/dashboard-reports/portfolio', {
    enabled: organizations.length > 0,
  })
  const clients = clientsWithPendingValidation(organizations, summary.data?.items ?? [])
  const lists = useQueries({
    queries: clients.map((client) => ({
      queryKey: ['dashboard-reports', 'review-queue', client.id, 'list'],
      queryFn: ({ signal }: { signal: AbortSignal }) => api<{ items: Parameters<typeof waitingAssessment>[0] }>(ASSESSMENTS, withTenant({ signal }, client.id)),
    })),
  })
  const waiting = new Map(clients.flatMap((client, i) => {
    const found = lists[i]?.data ? waitingAssessment(lists[i].data.items, FRAMEWORKS) : null
    return found ? [[client.id, found] as const] : []
  }))
  const unreadable = clients.filter((_, i) => lists[i]?.isError)
  const rows = buildReviewRows(clients, waiting, todayIso())
  const paged = usePaged(rows, PAGE_SIZE)

  if (organizations.length === 0) {
    return <>{header}<EmptyState icon={<ClipboardCheck className="size-5" aria-hidden />} title="Ainda não tem clientes atribuídos">Quando lhe atribuírem uma organização, as avaliações dela aparecem aqui.</EmptyState></>
  }
  if (summary.isPending) return <>{header}<SkeletonRows rows={4} label="A carregar a fila…" /></>
  const notYet = summary.isError && summary.error instanceof ApiError && [404, 501].includes(summary.error.status)
  if (summary.isError && !notYet) return <>{header}<ErrorState error={summary.error} onRetry={() => summary.refetch()} /></>
  if (lists.some((q) => q.isPending)) return <>{header}<SkeletonRows rows={4} label="A carregar a fila…" /></>

  return (
    <>
      {header}
      {unreadable.length > 0 && (
        <div className="mb-4">
          <Note>Não foi possível ler as avaliações de {unreadable.map((c) => c.name).join(', ')}. Abra o cliente para as ver.</Note>
        </div>
      )}
      {rows.length === 0 ? (
        <EmptyState icon={<ClipboardCheck className="size-5" aria-hidden />} title="Nada à espera de revisão">
          Quando um cliente submeter a avaliação e os resultados estiverem calculados, ela aparece aqui.
        </EmptyState>
      ) : (
        <Card className="flex flex-col">
          <ol aria-label="Avaliações à espera de revisão">
            {paged.shown.map((row) => <ReviewRowItem key={row.tenantId} row={row} />)}
          </ol>
          <Pager page={paged.page} pageSize={PAGE_SIZE} total={paged.total} onPage={paged.setPage} />
        </Card>
      )}
    </>
  )
}

function ReviewRowItem({ row }: { row: ReviewRow }) {
  const { api, can } = useHost()
  const inPane = usePaneMode()
  const detail = useQueries({
    queries: [{
      queryKey: ['dashboard-reports', 'review-queue', row.tenantId, 'detail', row.assessmentId],
      queryFn: ({ signal }: { signal: AbortSignal }) => api<ReviewAssessmentDetail>(`${ASSESSMENTS}/${encodeURIComponent(row.assessmentId)}`, withTenant({ signal }, row.tenantId)),
    }],
  })[0]
  const counts = detail.data ? countAnswers(detail.data) : null
  const ai = useInlineAssistant('organization', row.tenantId)
  const figure = (n: number | undefined) => (n === undefined ? '—' : String(n))
  return (
    <li className={`flex flex-col gap-3 border-b border-line-soft last:border-b-0 ${inPane ? 'px-3 py-2' : 'px-5 py-3.5'}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[0.9375rem] font-bold">{row.client}</p>
          <p className="text-sm text-ink-soft">
            {frameworkName(row.framework)} · Submetida em {formatDate(row.since)} ({waitingText(row.days)})
          </p>
          <p className="text-sm text-ink-soft">
            Respostas «Não sei»: <strong className="text-ink">{figure(counts?.uncertain)}</strong> · Perguntas sem evidência: <strong className="text-ink">{figure(counts?.withoutEvidence)}</strong>
            {detail.isError && <span> ({errorMessage(detail.error)})</span>}
          </p>
        </div>
        <Link to={row.to} className={buttonClass({ variant: 'secondary', size: 'sm' })}>Rever</Link>
      </div>
      {can('conversation', 'write') && (
        <InlineAi label="Pré-revisão com IA" question={PRE_REVIEW_QUESTION} {...ai} />
      )}
    </li>
  )
}
