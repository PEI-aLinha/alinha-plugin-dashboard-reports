import { Link } from 'react-router'
import { Check, Clock } from 'lucide-react'
import { buttonClass, Card, usePaneMode } from '@alinha/ui'
import { STEP_STATE_LABEL, type ClientStep, type StepState } from './clientHome'

/** Paths relative to the home page (`…/:org/dashboard`). */
const sibling = (path: string) => `../${path}`

const STATE_CLASS: Record<StepState, string> = {
  'not-started': 'border border-line text-ink-soft',
  'in-progress': 'bg-brand-soft text-brand',
  done: 'bg-signal-soft text-brand',
}

/**
 * "O que fazer a seguir": the getting-started guide. Each step says how long it takes, where the person is (not
 * started, in progress, done: from what the plugins already hold) and links to where it is done.
 */
export function GettingStartedCard({ steps }: { steps: readonly ClientStep[] }) {
  const inPane = usePaneMode()
  const done = steps.filter((s) => s.done).length
  const current = steps.findIndex((s) => !s.done)
  return (
    <section aria-labelledby="getting-started-title">
      <Card className="flex flex-col">
        <header className={`flex items-start justify-between gap-4 border-b border-line-soft ${inPane ? 'px-3 py-2' : 'px-5 py-3.5'}`}>
          <h2 id="getting-started-title" className="section-title">O que fazer a seguir</h2>
          <span className="shrink-0 text-sm font-semibold text-ink-soft">{done} de {steps.length} feitos</span>
        </header>
        <ol>
          {steps.map((step, i) => (inPane && step.done ? null : (
            <li key={step.id} aria-current={i === current ? 'step' : undefined}
              className={`flex flex-wrap items-center border-b border-line-soft last:border-b-0 ${inPane ? 'gap-2.5 px-3 py-2' : 'gap-3.5 px-5 py-3.5'} ${i === current ? 'bg-signal-soft/40' : ''}`}>
              <span className={`grid size-7 shrink-0 place-items-center rounded-full text-[0.75rem] font-extrabold ${step.done ? 'bg-signal-soft text-brand' : i === current ? 'bg-brand text-white' : 'border border-line text-ink-soft'}`}>
                {step.done ? <Check className="size-3.5" strokeWidth={3} aria-hidden /> : i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className={step.done ? 'text-[0.9375rem] text-ink-soft line-through decoration-line' : 'text-[0.9375rem] font-bold'}>{step.label}</p>
                {step.hint && !step.done && !inPane && <p className="text-sm text-ink-soft">{step.hint}</p>}
              </div>
              <span className="flex shrink-0 items-center gap-1 text-sm text-ink-soft">
                <Clock className="size-3.5" aria-hidden />{step.duration}
              </span>
              {!inPane && (
                <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[0.75rem] font-bold ${STATE_CLASS[step.state]}`}>
                  {STEP_STATE_LABEL[step.state]}
                </span>
              )}
              {step.action && !step.done && (
                <Link to={sibling(step.action.to)} relative="path"
                  className={buttonClass({ variant: i === current ? 'primary' : 'secondary', size: 'sm' })}>{step.action.label}</Link>
              )}
            </li>
          )))}
        </ol>
      </Card>
    </section>
  )
}
