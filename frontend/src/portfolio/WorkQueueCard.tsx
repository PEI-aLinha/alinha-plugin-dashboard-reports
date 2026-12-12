import { useState } from 'react'
import { Link } from 'react-router'
import { buttonClass, Card, Pager, usePaged } from '@alinha/ui'
import { OwnerAndDue } from '../week/OwnerAndDue'
import { TYPE_LABEL, TYPE_ORDER, countByType, type WorkItem, type WorkType } from './workQueue'

const QUEUE_PAGE_SIZE = 10

const ageText = (days: number | null) => (days === null ? '' : days === 0 ? 'hoje' : days === 1 ? 'há 1 dia' : `há ${days} dias`)

/**
 * "Fila de trabalho" (dashboard-reports#16): what needs the consultant across every client, most urgent first (the
 * rule is in workQueue.ts), with a filter by type that also shows how many of each there are.
 */
export function WorkQueueCard({ queue, clients }: { queue: readonly WorkItem[]; clients: number }) {
  const [filter, setFilter] = useState<WorkType | null>(null)
  const counts = countByType(queue)
  const shown = filter ? queue.filter((i) => i.type === filter) : queue
  const needing = new Set(queue.map((i) => i.tenantId)).size
  const paged = usePaged(shown, QUEUE_PAGE_SIZE)
  const choose = (next: WorkType | null) => { setFilter(next); paged.setPage(0) }
  return (
    <section aria-labelledby="work-queue-title">
      <Card className="flex flex-col">
        <div className="flex flex-col gap-2 border-b border-line-soft px-5 py-3.5">
          <h2 id="work-queue-title" className="section-title">Fila de trabalho</h2>
          <p className="text-sm text-ink-soft">
            {needing === 0
              ? `Nada à espera de si nos ${clients} clientes.`
              : `${needing} de ${clients} clientes precisam de si; ${clients - needing} ${clients - needing === 1 ? 'está' : 'estão'} em ordem.`}
          </p>
          <div role="group" aria-label="Filtrar por tipo" className="flex flex-wrap gap-2">
            <button type="button" aria-pressed={filter === null} onClick={() => choose(null)}
              className={buttonClass({ variant: filter === null ? 'primary' : 'secondary', size: 'sm' })}>
              Tudo ({queue.length})
            </button>
            {TYPE_ORDER.filter((t) => counts[t] > 0).map((t) => (
              <button key={t} type="button" aria-pressed={filter === t} onClick={() => choose(t)}
                className={buttonClass({ variant: filter === t ? 'primary' : 'secondary', size: 'sm' })}>
                {TYPE_LABEL[t]} ({counts[t]})
              </button>
            ))}
          </div>
        </div>
        {shown.length > 0 && (
          <ol>
            {paged.shown.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-line-soft px-5 py-3.5 last:border-b-0">
                <div className="min-w-0 flex-1">
                  <p className="text-[0.9375rem] font-bold">{i.client}: {i.title}</p>
                  <p className="text-sm text-ink-soft">
                    {TYPE_LABEL[i.type]} · {i.why}{i.ageDays !== null && ` (${ageText(i.ageDays)})`}
                  </p>
                  <OwnerAndDue owner={i.owner} dueOn={i.dueOn} assignTo={i.assignTo} />
                </div>
                <Link to={i.to} className={buttonClass({ variant: 'secondary', size: 'sm' })}>{i.label}</Link>
              </li>
            ))}
          </ol>
        )}
        <Pager page={paged.page} pageSize={QUEUE_PAGE_SIZE} total={paged.total} onPage={paged.setPage} />
      </Card>
    </section>
  )
}
