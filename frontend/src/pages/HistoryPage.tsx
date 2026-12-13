import { useEffect, useState } from 'react'
import { History } from 'lucide-react'
import type { AuditEventDto, AuditEventPageDto } from '@alinha/api-client'
import { formatDateTime, SYSTEM_NAME, SYSTEM_SUBJECT, useApiQuery, useHost, useUserNames } from '@alinha/plugin-sdk'
import { Button, Card, DateInput, EmptyState, ErrorState, Field, HistoryList, PageHeader, Select, SkeletonRows, usePaneMode, type HistoryItem } from '@alinha/ui'
import { PageAi, type AiQuestion } from '../PageAi'
import { historyQuery, invalidRange, isFiltered, NO_FILTERS, type HistoryFilters } from '../history/filters'
import { actionLabel, actorLabel, contextLabel, detailsText, ENTITY_TYPES, isRiskLinkChange, RISK_LINKS, RISK_LINKS_LABEL } from '../history/labels'

/** One audit event as a line of the timeline (dashboard-reports#25): what, who, when, on what, and whether AI wrote it. */
function timelineItem(event: AuditEventDto, who: string): HistoryItem {
  const details = [detailsText(event), event.provenance && `Sugerido por IA (${event.provenance.model}).`].filter(Boolean).join(' ')
  return {
    id: event.id,
    actor: { name: who, kind: event.actor === SYSTEM_SUBJECT ? 'system' : 'person' },
    summary: actionLabel(event.action),
    details: details || undefined,
    at: event.occurredAt,
    when: formatDateTime(event.occurredAt),
    context: contextLabel(event),
    aiGenerated: !!event.provenance,
  }
}

/** Every entity type, with "Riscos ↔ roadmap" right after "Riscos" (dashboard-reports#20). */
const ENTITY_OPTIONS = [
  { value: 'all', label: 'Tudo' },
  ...Object.entries(ENTITY_TYPES).flatMap(([value, label]) =>
    value === 'risk' ? [{ value, label }, { value: RISK_LINKS, label: RISK_LINKS_LABEL }] : [{ value, label }],
  ),
]

/** "Only mine" needs to know who is signed in: without a user it would quietly show everyone's changes. */
function actorOptions(signedIn: boolean) {
  return [
    { value: 'all', label: 'Todos' },
    ...(signedIn ? [{ value: 'me', label: 'Só as minhas alterações' }] : []),
    { value: 'system', label: `Só as automáticas (${SYSTEM_NAME})` },
  ]
}

/** The empty state's title. [morePages]: "Riscos ↔ roadmap" keeps only some risk entries, so another page may have some. */
function emptyTitle(filtered: boolean, morePages: boolean): string {
  if (morePages) return 'Nenhuma ligação ao roadmap nesta página'
  return filtered ? 'Nenhuma alteração com estes filtros' : 'Ainda não há alterações registadas'
}

/** The query string of a history path without its page, to tell a page change from a filter change. */
function withoutPage(path: unknown): string | null {
  if (typeof path !== 'string') return null
  const params = new URLSearchParams(path.split('?')[1] ?? '')
  params.delete('page')
  return params.toString()
}

const AI_QUESTIONS: readonly [AiQuestion, ...AiQuestion[]] = [
  { label: 'Resumir as alterações com IA', question: 'Resume, em poucas frases, as alterações mais recentes feitas nesta organização e diz se alguma merece atenção.' },
  { label: 'Quem mudou mais?', question: 'Quem fez mais alterações nesta organização recentemente e sobre que assuntos?' },
]

/**
 * Change history of one client organization (dashboard-reports#6, US09): who changed what and when, read from the
 * core's audit trail (`GET /api/audit/events`). Consultant area only; the route needs `audit:read`.
 */
export function HistoryPage() {
  const { user } = useHost()
  const inPane = usePaneMode()
  const [filters, setFilters] = useState<HistoryFilters>(NO_FILTERS)
  const [page, setPage] = useState(0)
  const badRange = invalidRange(filters)

  const myId = user?.id ?? null
  const query = historyQuery(filters, page, myId)
  const firstPage = historyQuery(filters, 0, myId)
  const history = useApiQuery<AuditEventPageDto>(['dashboard-reports', 'history'], `/audit/events?${query}`, {
    enabled: !badRange,
    // Keeps the current page on screen while the next one loads, so the table does not jump. Only between pages of
    // the same filters: after a filter change, the old rows would read as results of the new filter.
    placeholderData: (previous, previousQuery) =>
      withoutPage(previousQuery?.queryKey.at(-1)) === firstPage ? previous : undefined,
  })

  // A failed names call only turns the names into "Utilizador": the history itself still shows (alinha#204).
  const { nameOf } = useUserNames(history.data?.items.map((e) => e.actor) ?? [])
  const who = (actor: string) => actorLabel(actor, user, nameOf)

  const change = (patch: Partial<HistoryFilters>) => {
    setFilters((f) => ({ ...f, ...patch }))
    setPage(0)
  }
  const filtered = isFiltered(filters)
  const linksOnly = filters.entityType === RISK_LINKS

  const data = history.data
  // The API answers every risk entry for "Riscos ↔ roadmap": the page keeps the ones that changed links.
  const items = data ? (linksOnly ? data.items.filter(isRiskLinkChange) : data.items) : []
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1
  // When the history gets shorter while a later page is open, go to the last page that still exists. Only on a real
  // answer: placeholder data is the previous query's, and its total says nothing about the page being loaded.
  const lastPage = pages - 1
  const settled = !!data && !history.isPlaceholderData
  useEffect(() => {
    if (settled && page > lastPage) setPage(lastPage)
  }, [settled, page, lastPage])

  const filterForm = (
    <form role="search" aria-label="Filtrar o histórico" onSubmit={(e) => e.preventDefault()} className={inPane ? 'mb-3 mt-2 grid gap-3' : 'mb-5 grid gap-4 md:grid-cols-4'}>
      <Field label="Sobre">
        {(p) => <Select id={p.id} value={filters.entityType} onChange={(v) => change({ entityType: v })} options={ENTITY_OPTIONS} />}
      </Field>
      <Field label="Quem">
        {(p) => (
          <Select id={p.id} value={filters.actor} onChange={(v) => change({ actor: v as HistoryFilters['actor'] })} options={actorOptions(!!user)} />
        )}
      </Field>
      <Field label="Desde" optional>
        {(p) => <DateInput id={p.id} value={filters.fromDay} onChange={(day) => change({ fromDay: day })} />}
      </Field>
      <Field label="Até" optional error={badRange ? 'Esta data é anterior à data "Desde".' : undefined}>
        {(p) => (
          <DateInput
            id={p.id}
            value={filters.toDay}
            describedBy={p.describedBy}
            invalid={p.invalid}
            onChange={(day) => change({ toDay: day })}
          />
        )}
      </Field>
    </form>
  )

  return (
    <>
      <PageHeader
        title="Histórico de alterações"
        subtitle="Quem mudou o quê e quando nesta organização. Este registo não pode ser alterado nem apagado."
      />
      <PageAi questions={AI_QUESTIONS} />

      {inPane ? (
        <details className="text-sm">
          <summary className="cursor-pointer font-semibold text-ink-soft">Filtros{filtered ? ' (ativos)' : ''}</summary>
          {filterForm}
        </details>
      ) : filterForm}

      {badRange ? null : history.isPending ? (
        <SkeletonRows rows={6} label="A carregar o histórico…" />
      ) : history.isError ? (
        <ErrorState error={history.error} onRetry={() => history.refetch()} />
      ) : (
        <div aria-busy={history.isPlaceholderData || undefined} className={history.isPlaceholderData ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
        <Card className="p-0">
          {items.length > 0 ? (
            <div className={inPane ? 'px-3 py-2' : 'px-6 py-5 max-md:px-4'}>
              <HistoryList items={items.map((e) => timelineItem(e, who(e.actor)))} />
            </div>
          ) : (
            <EmptyState className="border-0" icon={<History className="size-5" aria-hidden />} title={emptyTitle(filtered, linksOnly && pages > 1)}>
              {filtered ? (
                <Button variant="secondary" size="sm" onClick={() => change(NO_FILTERS)}>
                  Limpar os filtros
                </Button>
              ) : (
                'Quando alguém mudar os dados desta organização, a alteração aparece aqui.'
              )}
            </EmptyState>
          )}
          {data && data.total > data.pageSize && (
            <nav aria-label="Páginas do histórico" className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft px-5 py-3">
              <span className="text-[0.8125rem] text-ink-soft" aria-live="polite">
                {/* With "Riscos ↔ roadmap" the total counts every risk change, not only the links shown. */}
                Página {page + 1} de {pages}
                {!linksOnly && ` · ${data.total} alterações`}
              </span>
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
                  Anterior
                </Button>
                <Button variant="secondary" size="sm" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>
                  Seguinte
                </Button>
              </div>
            </nav>
          )}
        </Card>
        </div>
      )}
    </>
  )
}
