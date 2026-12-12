import { CalendarDays } from 'lucide-react'
import type { components } from '@alinha/api-client'
import { formatDate, useApiQuery, useAskAssistant, useHost } from '@alinha/plugin-sdk'
import { Badge, Card, EmptyState, ErrorState, InlineAi, PageHeader, Pager, SkeletonRows, usePaged } from '@alinha/ui'
import { frameworkLabel, SUMMARY_PATH, todayIso, type ClientDashboard } from '../compliance/compliance'
import { useDeadlineActions, type Audience } from '../compliance/useComplianceData'
import { TASKS_PATH } from '../home/useClientHomeData'
import { buildCalendar, monthLabel, type CalendarItem, type CalendarUrgency } from './calendar'

type Task = Pick<components['schemas']['Task'], 'id' | 'title' | 'dueDate' | 'status' | 'typeLabel'>

const ITEMS_PER_PAGE = 15

/** Asked of the agent; it reads the roadmap, the tasks and the readiness with its own tools. */
export const CALENDAR_QUESTION =
  'Do que tem prazo nas próximas semanas, o que devo tratar primeiro e porquê? Responde com pontos curtos.'

const KIND_LABEL: Record<CalendarItem['kind'], string> = { task: 'Tarefa', action: 'Ação do plano', renewal: 'Renovação' }
const URGENCY_LABEL: Record<CalendarUrgency, string | null> = { overdue: 'Em atraso', soon: 'Em breve', later: null }

/**
 * "Calendário": every date the platform holds for the organization in one list: the roadmap's actions, the team's
 * tasks and the day each assessment should be redone, grouped by month. It only shows dates, it sets none; what is
 * late comes first in its month and is marked in words, not by colour alone.
 */
export function CalendarPage({ audience }: { audience: Audience }) {
  const { can } = useHost()
  const ask = useAskAssistant()
  const summary = useApiQuery<ClientDashboard>(['dashboard-reports', 'calendar', 'summary'], SUMMARY_PATH, { enabled: can('dashboard', 'read') })
  const actions = useDeadlineActions(can('roadmap', 'read'), audience === 'client')
  const tasks = useApiQuery<Task[]>(['dashboard-reports', 'calendar', 'tasks'], TASKS_PATH, { enabled: can('task', 'manage') })

  const header = <PageHeader title="Calendário" subtitle="Tudo o que tem data: ações do plano, tarefas da equipa e a renovação da avaliação." />
  const loading = summary.isPending && can('dashboard', 'read') || actions.isPending && can('roadmap', 'read') || tasks.isPending && can('task', 'manage')
  if (loading) return <>{header}<SkeletonRows rows={5} label="A carregar o calendário…" /></>
  const failure = summary.error ?? tasks.error
  if (summary.isError || tasks.isError) return <>{header}<ErrorState error={failure} onRetry={() => { void summary.refetch(); void tasks.refetch() }} /></>
  if (actions.isError) return <>{header}<ErrorState error={new Error('actions')} onRetry={() => void actions.refetch()} /></>

  const items = buildCalendar({
    actions: actions.data?.actions ?? [],
    tasks: tasks.data ?? [],
    frameworks: (summary.data?.frameworks ?? []).map((f) => ({ framework: f.framework, title: frameworkLabel(f.framework), validatedAt: f.validatedAt })),
  }, todayIso())

  if (items.length === 0) {
    return (
      <>
        {header}
        <EmptyState icon={<CalendarDays className="size-5" aria-hidden />} title="Nada com data por agora">
          Quando houver ações com prazo, tarefas atribuídas ou uma avaliação para renovar, aparecem aqui.
        </EmptyState>
      </>
    )
  }
  return (
    <>
      {header}
      {can('conversation', 'write') && <InlineAi className="mb-6" label="O que tratar primeiro, com IA" question={CALENDAR_QUESTION} onAsk={ask} />}
      <Months items={items} />
    </>
  )
}

/** The client's own calendar: only what the consultant has validated (as the home's deadlines). */
export const ClientCalendarPage = () => <CalendarPage audience="client" />

/** The consultant's view of one client: the roadmap as it is, validated or not. */
export const ConsultantCalendarPage = () => <CalendarPage audience="consultant" />

function Months({ items }: { items: CalendarItem[] }) {
  const paged = usePaged(items, ITEMS_PER_PAGE)
  const months = new Map<string, CalendarItem[]>()
  for (const item of paged.shown) {
    const label = monthLabel(item.date)
    months.set(label, [...(months.get(label) ?? []), item])
  }
  return (
    <div className="flex flex-col gap-6">
      {[...months].map(([label, list]) => (
        <section key={label} aria-label={label}>
          <h2 className="section-title mb-2 first-letter:uppercase">{label}</h2>
          <Card className="overflow-hidden p-0">
            <ul className="divide-y divide-line-soft">
              {list.map((item) => <CalendarRow key={item.id} item={item} />)}
            </ul>
          </Card>
        </section>
      ))}
      <Pager page={paged.page} pageSize={ITEMS_PER_PAGE} total={paged.total} onPage={paged.setPage} className="rounded-lg border" />
    </div>
  )
}

function CalendarRow({ item }: { item: CalendarItem }) {
  const urgency = URGENCY_LABEL[item.urgency]
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
      <div className="min-w-0 flex-1">
        <p className="text-[0.9375rem] font-semibold">{item.title}</p>
        <p className="text-[0.8125rem] text-ink-soft">{KIND_LABEL[item.kind]} · {item.context}</p>
      </div>
      <div className="flex items-center gap-2 text-[0.8125rem]">
        {urgency && <Badge tone={item.urgency === 'overdue' ? 'dark' : 'outline'}>{urgency}</Badge>}
        <time dateTime={item.date} className="text-ink-soft">{formatDate(item.date)}</time>
      </div>
    </li>
  )
}
