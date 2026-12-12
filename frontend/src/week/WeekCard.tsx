import { Link } from 'react-router'
import { buttonClass, Card, SkeletonRows } from '@alinha/ui'
import type { WeekAction } from './weekActions'

/** A short list: past this, the least urgent are only counted. */
const SHOWN = 5

interface WeekCardProps {
  actions: readonly WeekAction[]
  isPending?: boolean
  failed?: boolean
  onRetry?: () => void
}

/** "O que fazer esta semana": what to do next, why, and where. The page passes `to` ready to link. */
export function WeekCard({ actions, isPending = false, failed = false, onRetry }: WeekCardProps) {
  const hidden = actions.length - SHOWN
  return (
    <section aria-labelledby="week-title">
      <Card className="flex flex-col">
        <h2 id="week-title" className="section-title border-b border-line-soft px-5 py-3.5">O que fazer esta semana</h2>
        {isPending ? (
          <div className="px-5 py-3.5"><SkeletonRows rows={2} label="A preparar a lista da semana…" /></div>
        ) : (
          <>
            {actions.length > 0 && (
              <ol>
                {actions.slice(0, SHOWN).map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-line-soft px-5 py-3.5 last:border-b-0">
                    <div className="min-w-0 flex-1">
                      <p className="text-[0.9375rem] font-bold">{a.title}</p>
                      <p className="text-sm text-ink-soft">{a.why}</p>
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
