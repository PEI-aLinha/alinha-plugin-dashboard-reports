import { TrendingUp } from 'lucide-react'
import { useApiQuery } from '@alinha/plugin-sdk'
import type { ScoreHistoryDto } from '@alinha/api-client'
import { Card, Skeleton } from '@alinha/ui'
import { frameworkLabel, coverageText } from '../compliance/compliance'
import { SCORE_HISTORY_PATH, sparkline, trendSummary, type FrameworkHistory } from './trend'

const WIDTH = 120
const HEIGHT = 32

function Row({ history }: { history: FrameworkHistory }) {
  const line = sparkline(history.points, WIDTH, HEIGHT)
  const latest = history.points[history.points.length - 1]
  return (
    <li className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm font-bold">{frameworkLabel(history.framework)} · {coverageText(latest?.coverage)}</p>
        <p className="text-sm text-ink-soft">{trendSummary(history)}</p>
      </div>
      {line && (
        <svg width={WIDTH} height={HEIGHT} role="img" aria-label={`Evolução da cobertura de ${frameworkLabel(history.framework)}`}
          className="shrink-0 text-brand">
          <polyline points={line.points} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          <circle cx={line.last.x} cy={line.last.y} r="3" fill="currentColor" />
        </svg>
      )}
    </li>
  )
}

/** "Evolução": the coverage of each validated framework over time, with an honest empty state (dashboard-reports#12). */
export function ScoreTrendCard({ enabled = true }: { enabled?: boolean }) {
  const query = useApiQuery<ScoreHistoryDto>(['dashboard-reports', 'score-history'], SCORE_HISTORY_PATH, { enabled })
  let body
  if (query.isError) body = <p role="alert" className="text-sm text-ink-soft">Não foi possível carregar a evolução.</p>
  else if (query.isPending || !query.data) body = <Skeleton className="h-5 w-2/3" />
  else if (query.data.items.length === 0) {
    body = <p className="text-sm text-ink-soft">Ainda não há histórico. A evolução aparece depois da primeira validação e de alguns dias.</p>
  } else body = <ul className="flex flex-col gap-3">{query.data.items.map((h) => <Row key={h.framework} history={h} />)}</ul>
  return (
    <Card className="flex flex-col gap-3 px-5 py-4">
      <h3 className="flex items-center gap-2 text-[0.9375rem] font-bold">
        <span className="grid size-7 place-items-center rounded-[8px] bg-brand-soft text-brand"><TrendingUp className="size-4" aria-hidden /></span>
        Evolução da cobertura
      </h3>
      {body}
    </Card>
  )
}
