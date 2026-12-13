import { Link } from 'react-router'
import { Badge, buttonClass, Card } from '@alinha/ui'
import { isSurfaceFailure, SURFACE_LABEL } from './checks'
import { useSurface } from './useSurface'

const SHOWN_FAILURES = 5

/**
 * What the external checks found, on the client home before there are validated results (the compliance dashboard
 * shows them after). No control, coverage or verdict here: only what each check saw.
 */
export function SurfaceResults() {
  const { monitoring, evidence } = useSurface()
  const items = (evidence.data ?? []).filter((e) => !e.informational)
  const running = monitoring.data?.status === 'PENDING'
  if (items.length === 0 && !running) return null

  const failures = items.filter(isSurfaceFailure)
  const passed = items.filter((e) => e.outcome === 'PASS').length
  const unknown = items.filter((e) => e.outcome === 'UNKNOWN').length
  const summary = [
    `${passed} ${passed === 1 ? 'verificação passou' : 'verificações passaram'}`,
    `${failures.length} ${failures.length === 1 ? 'falhou' : 'falharam'}`,
    ...(unknown > 0 ? [`${unknown} por verificar`] : []),
  ].join(' · ')

  return (
    <section aria-labelledby="surface-title">
      <Card className="flex flex-col gap-3 px-5 py-4">
        <h2 id="surface-title" className="section-title">O que encontrámos no seu site e email</h2>
        {items.length === 0 ? (
          <p className="text-sm text-ink-soft">A primeira verificação está a decorrer. Os resultados aparecem aqui.</p>
        ) : (
          <>
            <p className="text-sm text-ink-soft">{summary}</p>
            {failures.length > 0 && (
              <ul className="flex flex-col gap-2" aria-label="Verificações que falharam">
                {failures.slice(0, SHOWN_FAILURES).map((e) => (
                  <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="flex min-w-0 flex-col">
                      <span className="font-semibold">{SURFACE_LABEL[e.check]}</span>
                      <span className="text-[0.8125rem] text-ink-soft">{e.host}</span>
                    </span>
                    <Badge tone="dark">Não cumpre</Badge>
                  </li>
                ))}
              </ul>
            )}
            <Link to="../integrations/external-surface" relative="path"
              className={buttonClass({ variant: 'secondary', size: 'sm', className: 'self-start' })}>
              Ver os resultados completos
            </Link>
          </>
        )}
      </Card>
    </section>
  )
}
