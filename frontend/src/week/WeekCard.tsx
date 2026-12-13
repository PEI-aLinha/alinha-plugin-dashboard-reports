import { Link } from 'react-router'
import { Cog } from 'lucide-react'
import { buttonClass, Card, SkeletonRows, usePaneMode } from '@alinha/ui'
import type { AutomaticItem } from './automatic'
import { OwnerAndDue } from './OwnerAndDue'
import type { WeekAction } from './weekActions'

/** A short list: past this, the least urgent are only counted. */
const SHOWN = 5

interface WeekCardProps {
  actions: readonly WeekAction[]
  /** What the platform already did on its own; the group is hidden when empty. */
  automatic?: readonly AutomaticItem[]
  isPending?: boolean
  failed?: boolean
  onRetry?: () => void
}

const groupTitle = 'border-b border-line-soft bg-paper-soft px-5 py-2 text-sm font-bold text-ink-soft'

/**
 * "O que fazer esta semana": first what the platform does on its own (only from real data), then what is left to the
 * person: what to do, why, who owns it, by when, and where. The page passes `to` and `assignTo` ready to link.
 */
export function WeekCard({ actions, automatic = [], isPending = false, failed = false, onRetry }: WeekCardProps) {
  const inPane = usePaneMode()
  const hidden = actions.length - SHOWN
  // Beside the chat only what is left to the person: what the platform did alone is reference, and each row is one line of meta.
  const showAutomatic = !inPane && automatic.length > 0
  const pad = inPane ? 'px-3 py-2' : 'px-5 py-3.5'
  return (
    <section aria-labelledby="week-title">
      <Card className="flex flex-col">
        <h2 id="week-title" className={`section-title border-b border-line-soft ${inPane ? 'px-3 py-2' : 'px-5 py-3.5'}`}>O que fazer esta semana</h2>
        {isPending ? (
          <div className="px-5 py-3.5"><SkeletonRows rows={2} label="A preparar a lista da semana…" /></div>
        ) : (
          <>
            {showAutomatic && (
              <>
                <h3 className={groupTitle}>O que o aLinha faz sozinho</h3>
                <ul aria-label="O que o aLinha faz sozinho">
                  {automatic.map((a) => (
                    <li key={a.id} className="flex items-start gap-3 border-b border-line-soft px-5 py-3 last:border-b-0">
                      <Cog className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
                      <div className="min-w-0">
                        <p className="text-[0.9375rem] font-bold">{a.title}</p>
                        <p className="text-sm text-ink-soft">{a.detail}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {showAutomatic && actions.length > 0 && <h3 className={`${groupTitle} border-t`}>O que falta a si</h3>}
            {!showAutomatic && actions.length > 0 && <h3 className="sr-only">O que falta a si</h3>}
            {actions.length > 0 && (
              <ol>
                {actions.slice(0, SHOWN).map((a) => (
                  <li key={a.id} className={`flex flex-wrap items-center justify-between gap-3 border-b border-line-soft last:border-b-0 ${pad}`}>
                    <div className="min-w-0 flex-1">
                      <p className="text-[0.9375rem] font-bold">{a.title}</p>
                      {!inPane && <p className="text-sm text-ink-soft">{a.why}</p>}
                      <OwnerAndDue owner={a.owner} dueOn={a.dueOn} assignTo={a.assignTo} />
                    </div>
                    <Link to={a.to} relative="path" className={buttonClass({ variant: 'secondary', size: 'sm' })}>{a.label}</Link>
                  </li>
                ))}
              </ol>
            )}
            {hidden > 0 && (
              <p className="px-5 py-3 text-sm text-ink-soft">
                E mais {hidden} {hidden === 1 ? 'ação menos urgente' : 'ações menos urgentes'}.
              </p>
            )}
            {actions.length === 0 && !failed && <p className="px-5 py-3.5 text-sm text-ink-soft">Nada urgente esta semana.</p>}
            {failed && (
              <div role="alert" className="flex flex-wrap items-center gap-3 px-5 py-3.5 text-sm text-ink-soft">
                <p>Não foi possível verificar tudo.</p>
                <button type="button" className="font-bold text-brand hover:underline" onClick={onRetry}>Tentar de novo</button>
              </div>
            )}
          </>
        )}
      </Card>
    </section>
  )
}
