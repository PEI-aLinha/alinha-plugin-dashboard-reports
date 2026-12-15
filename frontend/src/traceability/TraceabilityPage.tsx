import { useState } from 'react'
import { ChevronDown, ListTree } from 'lucide-react'
import { formatDate, useApiQuery } from '@alinha/plugin-sdk'
import { Badge, Card, Checkbox, EmptyState, ErrorState, Note, PageHeader, SkeletonRows, usePaneMode } from '@alinha/ui'
import { PageAi, type AiQuestion } from '../PageAi'
import {
  ACTION_STATUS_LABEL, CONTROL_STATUS_LABEL, DEFAULT_FRAMEWORK, LEVEL_LABEL, labelOf, OUTCOME_LABEL, PROVIDER_LABEL, REASON_LABEL,
  REQUIREMENT_STATUS_LABEL, STRENGTH_LABEL, traceabilityPath, type ControlTrace, type RequirementTrace, type Traceability,
} from './labels'

const AI_QUESTIONS: readonly [AiQuestion, ...AiQuestion[]] = [
  { label: 'Resumir as falhas com IA', question: 'Resume, em poucas frases, os requisitos legais desta organização que têm mais falhas e o que está previsto no roadmap para os fechar.' },
  { label: 'Por onde começar?', question: 'Que requisitos legais desta organização devo tratar primeiro e porquê?' },
]

/**
 * The consultant's traceability view of one client (alinha#26, FR38, FR39, US39): each legal requirement, the
 * controls that satisfy it, their gaps, the roadmap actions and the evidence. Statuses are the Compliance Engine's.
 */
export function TraceabilityPage() {
  const [onlyGaps, setOnlyGaps] = useState(false)
  const inPane = usePaneMode()
  const path = traceabilityPath(DEFAULT_FRAMEWORK, onlyGaps)
  // The previous answer stays on screen while the filter loads, so the checkbox keeps its focus (no skeleton swap).
  const trace = useApiQuery<Traceability>(['dashboard-reports', 'traceability'], path, {
    placeholderData: (previous) => previous,
  })

  const header = (
    <PageHeader title="Rastreabilidade"
      subtitle="De cada requisito legal aos controlos, às falhas, às ações do roadmap e às evidências." />
  )
  const view = trace.data
  if (!view && trace.isError) return <>{header}<ErrorState error={trace.error} onRetry={() => void trace.refetch()} /></>
  if (!view) return <>{header}<SkeletonRows rows={6} label="A carregar a rastreabilidade…" /></>

  const onlyGapsFilter = (
    <Checkbox label="Só requisitos com falhas" checked={onlyGaps} onChange={(e) => setOnlyGaps(e.target.checked)}
      disabled={!view.evaluated} />
  )

  return (
    <>
      {header}
      {view.evaluated && <PageAi questions={AI_QUESTIONS} />}
      {inPane ? (
        <details className="mb-3 text-sm">
          <summary className="cursor-pointer font-semibold text-ink-soft">Filtros</summary>
          <div className="mt-2">{onlyGapsFilter}</div>
        </details>
      ) : (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <p className="text-[0.8125rem] text-ink-soft">{view.catalogueTitle} · versão {view.catalogueVersion}</p>
          {onlyGapsFilter}
        </div>
      )}
      {!view.evaluated && (
        <Note className="mb-6">
          Esta organização ainda não tem uma avaliação concluída. O estado de cada controlo aparece aqui quando a
          avaliação for submetida.
        </Note>
      )}
      {trace.isError && <ErrorState error={trace.error} onRetry={() => void trace.refetch()} />}
      {view.requirements.length === 0 ? (
        onlyGaps && view.evaluated ? (
          <EmptyState icon={<ListTree className="size-5" aria-hidden />} title="Nenhum requisito com falhas">
            Todos os requisitos avaliados estão cumpridos.
          </EmptyState>
        ) : (
          <EmptyState icon={<ListTree className="size-5" aria-hidden />} title="Este referencial não tem requisitos" />
        )
      ) : (
        <ul role="list" aria-label="Requisitos" aria-busy={trace.isFetching || undefined}
          className={inPane ? 'flex flex-col gap-2' : 'flex flex-col gap-3'}>
          {view.requirements.map((r) => <li key={r.id}><Requirement requirement={r} /></li>)}
        </ul>
      )}
    </>
  )
}

function Requirement({ requirement: r }: { requirement: RequirementTrace }) {
  const inPane = usePaneMode()
  return (
    <Card className="p-0">
      <details className="group">
        <summary className={`flex cursor-pointer list-none items-start justify-between gap-3 rounded-[inherit] ${inPane ? 'px-3 py-2.5' : 'px-5 py-4'} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand`}>
          <span className="flex min-w-0 flex-col gap-1">
            <span className="text-[0.75rem] font-semibold text-muted">{r.id} · {r.reference}</span>
            <span className="text-[0.9375rem] font-semibold text-ink">{r.text}</span>
          </span>
          <span className="flex shrink-0 items-center gap-2">
            <Badge tone={r.status === 'gap' ? 'dark' : r.status === 'compliant' ? 'signal' : 'neutral'}>
              {r.status ? labelOf(REQUIREMENT_STATUS_LABEL, r.status) : 'Por avaliar'}
            </Badge>
            <ChevronDown className="size-4 text-ink-soft transition-transform group-open:rotate-180" aria-hidden />
          </span>
        </summary>
        <ul role="list" aria-label={`Controlos de ${r.id}`} className="flex flex-col divide-y divide-line-soft border-t border-line-soft">
          {r.controls.map((c) => <li key={c.id} className={inPane ? 'px-3 py-2.5' : 'px-5 py-4'}><Control control={c} /></li>)}
        </ul>
      </details>
    </Card>
  )
}

function Control({ control: c }: { control: ControlTrace }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-[0.75rem] font-semibold text-muted">{c.id} · nível {labelOf(LEVEL_LABEL, c.level)}</span>
          <span className="text-[0.9375rem] text-ink">{c.title}</span>
          {c.reason && <span className="text-[0.8125rem] text-ink-soft">{labelOf(REASON_LABEL, c.reason)}</span>}
        </span>
        <Badge tone={c.status === 'compliant' ? 'signal' : c.status ? 'dark' : 'neutral'}>
          {c.status ? labelOf(CONTROL_STATUS_LABEL, c.status) : 'Por avaliar'}
        </Badge>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <section aria-label={`Ações de ${c.id}`} className="flex flex-col gap-1">
          <h4 className="text-[0.75rem] font-bold text-ink-soft">Ações no roadmap</h4>
          {c.actions.length === 0 ? (
            <p className="text-[0.8125rem] text-muted">Ainda sem ações.</p>
          ) : (
            <ul role="list" className="flex flex-col gap-1 text-[0.8125rem]">
              {c.actions.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span>{a.title}{a.dueDate && <span className="text-ink-soft"> · até {formatDate(a.dueDate)}</span>}</span>
                  <Badge tone="neutral">{labelOf(ACTION_STATUS_LABEL, a.status)}</Badge>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-label={`Evidências de ${c.id}`} className="flex flex-col gap-1">
          <h4 className="text-[0.75rem] font-bold text-ink-soft">Evidências</h4>
          {c.evidence.length === 0 ? (
            <p className="text-[0.8125rem] text-muted">Ainda sem evidências recolhidas.</p>
          ) : (
            <ul role="list" className="flex flex-col gap-1 text-[0.8125rem]">
              {c.evidence.map((e) => (
                <li key={e.evidenceId}>
                  {labelOf(OUTCOME_LABEL, e.outcome)}
                  <span className="text-ink-soft">
                    {' · '}{labelOf(PROVIDER_LABEL, e.provider)}, {labelOf(STRENGTH_LABEL, e.strength)}, {formatDate(e.collectedAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
