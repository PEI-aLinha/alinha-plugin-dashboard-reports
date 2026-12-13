import { useState } from 'react'
import { Link } from 'react-router'
import { ArrowRight, CalendarDays } from 'lucide-react'
import type { components } from '@alinha/api-client'
import { buildCalendar, formatDate, monthLabel, useApiQuery, useHost, useInlineAssistant, type CalendarItem } from '@alinha/plugin-sdk'
import { Badge, Card, EmptyState, ErrorState, InlineAi, MonthCalendar, PageHeader, Pager, Segmented, SkeletonRows, buttonClass, usePaged, usePaneMode, type CalendarEntry } from '@alinha/ui'
import { frameworkLabel, SUMMARY_PATH, todayIso, type ClientDashboard } from '../compliance/compliance'
import { useDeadlineActions } from '../compliance/useComplianceData'
import { TASKS_PATH } from '../home/useClientHomeData'

type Task = Pick<components['schemas']['Task'], 'id' | 'title' | 'dueDate' | 'status' | 'typeLabel'>

const ITEMS_PER_PAGE = 15

/** Asked of the agent; it reads the roadmap, the tasks and the readiness with its own tools. */
export const CALENDAR_QUESTION =
  'Do que tem prazo nas próximas semanas, o que devo tratar primeiro e porquê? Responde com pontos curtos.'

const KIND_LABEL: Record<CalendarItem['kind'], string> = { task: 'Tarefa', action: 'Ação do plano', renewal: 'Renovação' }

type View = 'calendar' | 'list'

/**
 * "Calendário" of one client, for the consultant: every date the platform holds for it, the roadmap's actions (validated
 * or not), the team's tasks and the day each assessment should be redone, on a month grid or as a list grouped by
 * month. It only shows dates, it sets none; what is late is marked in words, not by colour alone. The client's own
 * calendar is the second view of «As minhas tarefas» (organization).
 */
export function CalendarPage({ initialView = 'calendar' }: { initialView?: View }) {
  const inPane = usePaneMode()
  const [chosenView, setView] = useState<View>(initialView)
  // Beside the chat a month grid is too narrow: it is always the list, so there is no switch either.
  const view: View = inPane ? 'list' : chosenView
  const { can } = useHost()
  const ai = useInlineAssistant()
  const summary = useApiQuery<ClientDashboard>(['dashboard-reports', 'calendar', 'summary'], SUMMARY_PATH, { enabled: can('dashboard', 'read') })
  const actions = useDeadlineActions(can('roadmap', 'read'), false)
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
      {can('conversation', 'write') && <InlineAi className="mb-6" label="O que tratar primeiro, com IA" question={CALENDAR_QUESTION} {...ai} />}
      {!inPane && <div className="mb-4"><Segmented ariaLabel="Ver como" value={view} onChange={setView} options={[{ value: 'calendar', label: 'Calendário' }, { value: 'list', label: 'Lista' }]} /></div>}
      {view === 'calendar' ? <MonthCalendar entries={items.map(entryOf)} today={todayIso()} /> : <Months items={items} />}
    </>
  )
}

const entryOf = (item: CalendarItem): CalendarEntry => ({
  id: item.id,
  date: item.date,
  title: item.title,
  detail: `${KIND_LABEL[item.kind]} · ${item.context}`,
  tone: item.urgency,
  // `..` leaves this page's route: the link is relative to the client's area (`roadmap`, `assessment/<id>`).
  action: item.href ? <Link to={`../${item.href}`} className={buttonClass({ variant: 'secondary' })}>Abrir<ArrowRight className="size-4" aria-hidden /></Link> : undefined,
})

/** The consultant's calendar of one client. */
export const ConsultantCalendarPage = () => <CalendarPage />

const OVERDUE_HEADING = 'Em atraso'
const MS_PER_DAY = 86_400_000

/** Whole days from [date] to [today], both `yyyy-MM-dd`. */
function daysLate(date: string, today: string): number {
  return Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / MS_PER_DAY)
}

/**
 * What is late comes first, as one group with its count, so the rows need no badge of their own; what is not late is
 * grouped by month. Paged over the whole list, so a group can continue on the next page.
 */
function Months({ items }: { items: CalendarItem[] }) {
  const inPane = usePaneMode()
  const paged = usePaged(items, ITEMS_PER_PAGE)
  const today = todayIso()
  const overdueTotal = items.filter((i) => i.urgency === 'overdue').length
  const groups = new Map<string, CalendarItem[]>()
  for (const item of paged.shown) {
    const label = item.urgency === 'overdue' ? OVERDUE_HEADING : monthLabel(item.date)
    groups.set(label, [...(groups.get(label) ?? []), item])
  }
  return (
    <div className={inPane ? 'flex flex-col gap-3' : 'flex flex-col gap-6'}>
      {[...groups].map(([label, list]) => (
        <section key={label} aria-label={label}>
          <h2 className="section-title mb-2 first-letter:uppercase">
            {label === OVERDUE_HEADING ? `${label} (${overdueTotal})` : label}
          </h2>
          <Card className="overflow-hidden p-0">
            <ul className="divide-y divide-line-soft">
              {list.map((item) => <CalendarRow key={item.id} item={item} today={today} />)}
            </ul>
          </Card>
        </section>
      ))}
      <Pager page={paged.page} pageSize={ITEMS_PER_PAGE} total={paged.total} onPage={paged.setPage} className="rounded-lg border" />
    </div>
  )
}

function CalendarRow({ item, today }: { item: CalendarItem; today: string }) {
  const inPane = usePaneMode()
  const late = item.urgency === 'overdue' ? daysLate(item.date, today) : 0
  return (
    <li className={`flex flex-wrap items-center justify-between gap-3 ${inPane ? 'px-3 py-2' : 'px-5 py-3.5'}`}>
      <div className="min-w-0 flex-1">
        <p className="text-[0.9375rem] font-semibold">{item.title}</p>
        <p className="text-[0.8125rem] text-ink-soft">{KIND_LABEL[item.kind]} · {item.context}</p>
      </div>
      <div className="flex flex-col items-end text-[0.8125rem]">
        <time dateTime={item.date} className="font-semibold text-ink">{formatDate(item.date)}</time>
        {item.urgency === 'overdue' && <span className="text-ink-soft">{late === 1 ? 'há 1 dia' : `há ${late} dias`}</span>}
        {item.urgency === 'soon' && <Badge tone="outline">Em breve</Badge>}
      </div>
    </li>
  )
}
