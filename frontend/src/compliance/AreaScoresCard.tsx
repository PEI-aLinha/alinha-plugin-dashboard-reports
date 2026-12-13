import { ProgressBar, usePaneMode } from '@alinha/ui'
import { AREA_EXPLANATION, frameworkAreas, type FrameworkWithAreas } from './areaScores'

/**
 * The score per area (Pessoas / Tecnologia / Processos) of each validated framework: the Compliance Engine's figures as
 * the dashboard summary carries them (NFR05), never computed here. Says so in one plain line, so nobody takes them for
 * an AI's opinion.
 */
export function AreaScoresBody({ frameworks }: { frameworks: readonly FrameworkWithAreas[] }) {
  const inPane = usePaneMode()
  const scored = frameworkAreas(frameworks)
  if (scored.length === 0) {
    return <p className="text-sm text-ink-soft">Ainda não há pontuação por área para esta avaliação.</p>
  }
  return (
    <div className="flex flex-col gap-3">
      {scored.map((f) => (
        <section key={f.framework} aria-label={`Áreas de ${f.label}`} className="flex flex-col gap-2.5">
          {scored.length > 1 && <h4 className="text-sm font-semibold">{f.label}</h4>}
          <ul className="flex flex-col gap-2.5">
            {f.bars.map((b) => (
              <li key={b.area} className="flex flex-col gap-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-semibold">{b.label}</span>
                  <span className="text-sm font-extrabold">{b.text}</span>
                </div>
                {b.percent !== null && !inPane && <ProgressBar value={b.percent} max={100} label={`${b.label}, ${f.label}`} />}
                {!inPane && <p className="text-[0.8125rem] text-ink-soft">{b.detail}</p>}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {!inPane && <p className="text-[0.8125rem] text-ink-soft">{AREA_EXPLANATION}</p>}
    </div>
  )
}
