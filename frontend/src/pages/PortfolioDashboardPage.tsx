import { Link, useNavigate } from 'react-router'
import { Briefcase } from 'lucide-react'
import type { PortfolioSummaryDto } from '@alinha/api-client'
import { ApiError, formatDate, formatNumber, formatPercent, useApiQuery, useHost, useInlineAssistant } from '@alinha/plugin-sdk'
import { Badge, DataTable, EmptyState, ErrorState, InlineAi, Note, PageHeader, SkeletonRows, StatCard, usePaneMode, type ColumnDef } from '@alinha/ui'
import { attentionReasons, clientStatus, hasWorkflowCounts, knownValue, portfolioRows, type ClientStatus, type PortfolioRow } from '../portfolio/portfolio'
import { todayIso } from '../compliance/compliance'
import { WorkQueueCard } from '../portfolio/WorkQueueCard'
import { buildWorkQueue, countByClient, type WorkItem } from '../portfolio/workQueue'

const STATUS_LABEL: Record<ClientStatus, string> = {
  attention: 'Precisa de atenção',
  // Not "Sem avaliação": the portfolio only knows evaluated assessments, so this is also a client half-way through one.
  'not-assessed': 'Sem resultados',
  assessed: 'Avaliado',
  'up-to-date': 'Sem pendentes',
}

/** Where the client is before its first results (not started, or answering) shows on its own overview. */
const NOT_ASSESSED_HINT = 'Abra o cliente para ver em que passo está.'

const clientPath = (row: PortfolioRow) => `/portfolio/${encodeURIComponent(row.organization.slug)}`

/**
 * The consultant's portfolio dashboard (dashboard-reports#3, FR26, US08): every assigned client, those needing
 * attention first. Portfolio area (`/portfolio/overview`, ADR 0006): no organization, no tenant header.
 */
/** How many of the work queue's first items go in the question: enough to rank, few enough to answer within the tool limit. */
const QUESTION_ITEMS = 3

/**
 * Asked of the portfolio assistant: the page's own most urgent items (what the consultant already sees), so it explains
 * and orders them instead of reading all clients' files, which hits the tool limit. It names each client in its answer.
 */
export function portfolioQuestion(queue: readonly WorkItem[]): string {
  const top = queue.slice(0, QUESTION_ITEMS).map((i) => `${i.client}: ${i.title}`).join('; ')
  return `Estes são os itens mais urgentes da minha fila de trabalho: ${top}. Explica, por cliente e em poucas linhas, porque precisam de mim primeiro e qual é o passo seguinte.`
}

export function PortfolioDashboardPage() {
  const { organizations = [], can } = useHost()
  const ai = useInlineAssistant('portfolio')
  const navigate = useNavigate()
  const inPane = usePaneMode()
  // The whole summary on purpose, never `?page=`: the figures above the table (clients needing attention, pending
  // validations), the work queue and the AI question add up across ALL clients, and the table rows join the summary
  // with the clients of the session (which only the session knows, including those with no figures yet), so a server
  // page of summaries would drop clients and skew the counts. Rendering stays fast through the table's own paging.
  const summary = useApiQuery<PortfolioSummaryDto>(['dashboard-reports', 'portfolio'], '/dashboard-reports/portfolio', {
    enabled: organizations.length > 0,
  })

  const header = (
    <PageHeader title="Painel da carteira" subtitle="Todos os seus clientes, com os que precisam de si primeiro." />
  )

  if (organizations.length === 0) {
    return (
      <>
        {header}
        <EmptyState icon={<Briefcase className="size-5" aria-hidden />} title="Ainda não tem clientes atribuídos">
          Quando lhe atribuírem uma organização, ela aparece aqui.
        </EmptyState>
      </>
    )
  }
  if (summary.isPending) return <>{header}<SkeletonRows rows={5} label="A carregar a carteira…" /></>
  // The figures come from dashboard-reports#2. Until that endpoint exists (404/501), the page still lists the clients.
  const notYet = summary.isError && summary.error instanceof ApiError && [404, 501].includes(summary.error.status)
  if (summary.isError && !notYet) return <>{header}<ErrorState error={summary.error} onRetry={() => summary.refetch()} /></>

  const rows = portfolioRows(organizations, summary.data?.items ?? [])
  const queue = buildWorkQueue(organizations, summary.data?.items ?? [], todayIso())
  const queued = countByClient(queue)
  // Without the figures, or when no client's count is known, the cards say "—", never a 0 nobody counted (#23).
  const noCounts = rows.some((r) => r.summary) && !rows.some((r) => r.summary && hasWorkflowCounts(r.summary))
  const needAttention = notYet || noCounts ? null : rows.filter((r) => clientStatus(r.summary) === 'attention').length
  const pendingCounts = rows.flatMap((r) => (r.summary ? [knownValue(r.summary, 'pendingValidations')] : []))
    .filter((n): n is number => n !== null)
  const pending = notYet || (rows.some((r) => r.summary) && pendingCounts.length === 0) ? null : pendingCounts.reduce((n, c) => n + c, 0)
  const gaps = (row: PortfolioRow) => (row.summary ? knownValue(row.summary, 'openGaps') : null)

  const columns: ColumnDef<PortfolioRow>[] = [
    {
      id: 'client',
      header: 'Cliente',
      cell: ({ row }) => (
        <Link to={clientPath(row.original)} className="font-semibold text-brand hover:underline">
          {row.original.organization.name}
        </Link>
      ),
    },
    { id: 'status', header: 'Estado', cell: ({ row }) => <StatusCell row={row.original} />, meta: { width: 260 } },
    {
      id: 'queue',
      header: 'Na fila',
      cell: ({ row }) => queued.get(row.original.organization.id) ?? '',
      meta: { width: 90, align: 'right' },
    },
    { id: 'coverage', header: 'Cobertura', cell: ({ row }) => formatPercent(row.original.summary?.coverage), meta: { width: 110, align: 'right' } },
    { id: 'gaps', header: 'Lacunas', cell: ({ row }) => formatNumber(gaps(row.original)), meta: { width: 100, align: 'right' } },
    {
      id: 'assessed',
      header: 'Última avaliação',
      cell: ({ row }) => formatDate(row.original.summary?.lastAssessedAt),
      meta: { width: 150 },
    },
  ]

  return (
    <>
      {header}
      {notYet && (
        <div className="mb-6">
          <Note>Os indicadores da carteira ainda não estão disponíveis. Por agora, só a lista de clientes.</Note>
        </div>
      )}
      {inPane ? (
        // One line instead of three cards: the work queue and the table below say the rest.
        <p aria-label="Resumo da carteira" className="mb-3 text-sm font-semibold">
          {formatNumber(rows.length)} clientes · {formatNumber(needAttention)} precisam de atenção · {formatNumber(pending)} validações pendentes
        </p>
      ) : (
        <div className="mb-6 flex flex-wrap gap-4">
          <Stat label="Clientes" value={formatNumber(rows.length)} />
          <Stat label="Precisam de atenção" value={formatNumber(needAttention)} />
          <Stat label="Validações pendentes" value={formatNumber(pending)} caption="Avaliações submetidas à espera da sua validação." />
        </div>
      )}
      {summary.data && (
        <div className={inPane ? 'mb-3 flex flex-col gap-3' : 'mb-6 flex flex-col gap-4'}>
          {can('conversation', 'write') && queue.length > 0 && <InlineAi label="O que rever primeiro, com IA" question={portfolioQuestion(queue)} {...ai} />}
          <WorkQueueCard queue={queue} clients={rows.length} />
        </div>
      )}
      <DataTable
        data={rows}
        columns={columns}
        getRowId={(r) => r.organization.id}
        pageSize={20}
        caption="Clientes da carteira, os que precisam de atenção primeiro"
        onRowClick={(r) => navigate(clientPath(r))}
        rowLabel={(r) => `Abrir ${r.organization.name}`}
        renderCard={(r) => (
          <div className="flex flex-col gap-1">
            <span className="font-semibold">{r.organization.name}</span>
            <StatusCell row={r} />
            <span className="text-[0.8125rem] text-muted">
              Cobertura {formatPercent(r.summary?.coverage)} · {formatNumber(gaps(r))} lacunas
            </span>
          </div>
        )}
      />
    </>
  )
}

/** A stat card that screen readers (and tests) can find by its label. */
function Stat({ label, value, caption }: { label: string; value: string; caption?: string }) {
  return (
    <div role="group" aria-label={label} className="flex min-w-0 flex-1">
      <StatCard label={label} value={value} caption={caption} />
    </div>
  )
}

function StatusCell({ row }: { row: PortfolioRow }) {
  const status = clientStatus(row.summary)
  const reasons = attentionReasons(row.summary)
  return (
    <div className="flex flex-col items-start gap-1">
      <Badge tone={status === 'attention' ? 'dark' : status === 'not-assessed' ? 'outline' : 'neutral'}>{STATUS_LABEL[status]}</Badge>
      {reasons && <span className="text-[0.8125rem] text-ink-soft">{reasons}</span>}
      {status === 'not-assessed' && <span className="text-[0.8125rem] text-ink-soft">{NOT_ASSESSED_HINT}</span>}
    </div>
  )
}
