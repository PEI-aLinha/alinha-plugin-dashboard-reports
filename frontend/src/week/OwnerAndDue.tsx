import { Link } from 'react-router'
import { formatDate } from '@alinha/plugin-sdk'

interface OwnerAndDueProps {
  owner: string | null
  /** `yyyy-MM-dd` or a date-time. */
  dueOn: string | null
  /** Where an owner is chosen, offered when there is none. */
  assignTo: string
}

/** Who and when, always said: "Sem responsável" (with the way to assign) and "Sem data" when unknown. */
export function OwnerAndDue({ owner, dueOn, assignTo }: OwnerAndDueProps) {
  return (
    <p className="mt-0.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-soft">
      <span>
        Responsável: {owner
          ? <strong className="text-ink">{owner}</strong>
          : (
            <>
              <strong className="text-ink">Sem responsável</strong>{' · '}
              <Link to={assignTo} relative="path" className="font-bold text-brand hover:underline">Atribuir</Link>
            </>
          )}
      </span>
      <span>Prazo: <strong className="text-ink">{dueOn ? formatDate(dueOn) : 'Sem data'}</strong></span>
    </p>
  )
}
