import type { ReactNode } from 'react'
import { useState } from 'react'
import { Link } from 'react-router'
import { CalendarClock, Download, Gauge, LifeBuoy, PlugZap, ShieldAlert, Users } from 'lucide-react'
import { ApiError, errorMessage, formatDate, useHost } from '@alinha/plugin-sdk'
import { Badge, buttonClass, Card, Eyebrow, RiskBadge, Skeleton, usePaneMode } from '@alinha/ui'
import {
  coveragePercent,
  coverageText,
  deadlines,
  frameworkLabel,
  providerLabel,
  riskTitle,
  todayIso,
  UNKNOWN,
  type ClientDashboard,
  type FrameworkAction,
  type Risk,
} from './compliance'
import { frameworkCards } from './frameworkCards'
import { AreaScoresBody } from './AreaScoresCard'
import { formatPhone, telHref } from '../phone'
import { useComplianceData, type Audience } from './useComplianceData'
import { exportReport } from '../report/report'
import { ScoreTrendCard } from '../trend/ScoreTrendCard'

/** Paths relative to the home page (`…/:org/dashboard`). */
const sibling = (path: string) => `../${path}`

const linkClass = 'text-sm font-bold text-brand hover:underline'

/**
 * The organization's compliance dashboard (dashboard-reports#4, FR27, US25), shown once an assessment is validated:
 * coverage per framework, the roadmap deadlines, the technical evidence, the top risks and, for the client, who to
 * contact. The consultant sees the same cards on their overview of the client, without the contact (it is them). Each
 * card loads on its own, so a source that fails or is not granted never hides the others. The figures are the
 * Compliance Engine's and the read models' (NFR05): nothing is computed here.
 */
export function ComplianceOverview({ audience = 'client' }: { audience?: Audience }) {
  const { summary, roadmap, risks } = useComplianceData(audience)
  // Beside the chat: coverage, areas, deadlines and risks only. The export, the trend, the automatic checks (the week
  // list and the results page say it) and the contact are reference and left out.
  const inPane = usePaneMode()
  return (
    <section aria-labelledby="compliance-title" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="compliance-title" className="text-lg font-bold">Conformidade</h2>
        {/* Only here, so only once an assessment is validated: the same rule the server applies (409 before). */}
        {!inPane && <ExportReport />}
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Widget icon={<Gauge className="size-4" aria-hidden />} title="Cobertura por regulamento" state={summary} openInPane>
          {(d) => <Coverage dashboard={d} roadmap={roadmap.missing || roadmap.isError ? undefined : roadmap.data} />}
        </Widget>
        <Widget icon={<Users className="size-4" aria-hidden />} title="Pontuação por área" state={summary} openInPane>
          {(d) => <AreaScoresBody frameworks={d.frameworks} />}
        </Widget>
        {!inPane && <ScoreTrendCard />}
        <Widget icon={<CalendarClock className="size-4" aria-hidden />} title="Próximos prazos" state={roadmap}
          missing="Os prazos do plano de ação ainda não aparecem aqui.">
          {(r) => <Deadlines actions={r.actions} />}
        </Widget>
        <Widget icon={<ShieldAlert className="size-4" aria-hidden />} title="Riscos principais" state={risks}
          missing="Os riscos aparecem depois de a avaliação ser validada.">
          {(r) => <TopRisks risks={r.items} />}
        </Widget>
        {!inPane && (
          <Widget icon={<PlugZap className="size-4" aria-hidden />} title="Verificações automáticas" state={summary}>
            {(d) => <Evidence dashboard={d} />}
          </Widget>
        )}
        {audience === 'client' && !inPane && (
          <Widget icon={<LifeBuoy className="size-4" aria-hidden />} title="Contacto para urgências" state={summary}>
            {(d) => <Consultant dashboard={d} />}
          </Widget>
        )}
      </div>
    </section>
  )
}

/** The board/auditor report (dashboard-reports#5): a PDF the server only gives once the consultant has validated. */
function ExportReport() {
  const { tenantId, organization } = useHost()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function download() {
    setBusy(true)
    setError(null)
    try {
      await exportReport(tenantId, `relatorio-de-conformidade-${organization?.slug ?? 'organizacao'}.pdf`)
    } catch (e) {
      setError(e instanceof ApiError && e.status === 409
        ? 'O relatório fica disponível depois de a consultoria validar os resultados.'
        : errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button type="button" className={buttonClass({ variant: 'secondary', size: 'sm' })} disabled={busy} onClick={() => void download()}>
        <Download className="size-4" aria-hidden />
        {busy ? 'A preparar o PDF…' : 'Exportar PDF'}
      </button>
      {error && <p role="alert" className="text-sm text-ink-soft">{error}</p>}
    </div>
  )
}

interface WidgetState<T> {
  data: T | undefined
  isPending: boolean
  isError: boolean
  refetch: () => unknown
  /** Not granted, or not there yet (no roadmap, register closed): says [missing] instead of failing. */
  missing?: boolean
}

/** One card: its title, then loading, a short failure with a retry, the [missing] text or the content. */
function Widget<T>({ icon, title, state, missing, children, openInPane = false }: {
  /** Beside the chat the widget is a folded row; this one starts open. */
  openInPane?: boolean
  icon: ReactNode
  title: string
  state: WidgetState<T>
  missing?: string
  children: (data: T) => ReactNode
}) {
  const inPane = usePaneMode()
  let body: ReactNode
  if (state.missing && missing) body = <p className="text-sm text-ink-soft">{missing}</p>
  else if (state.isError) {
    body = (
      <div role="alert" className="flex flex-col items-start gap-2 text-sm text-ink-soft">
        <p>Não foi possível carregar estes dados.</p>
        <button type="button" className={linkClass} aria-label={`Tentar de novo: ${title}`} onClick={() => void state.refetch()}>
          Tentar de novo
        </button>
      </div>
    )
  } else if (state.isPending || state.data === undefined) {
    body = <div role="status" aria-label={`A carregar ${title.toLocaleLowerCase('pt-PT')}`} className="flex flex-col gap-2"><Skeleton className="h-5 w-2/3" /><Skeleton className="h-4 w-full" /></div>
  } else body = children(state.data)
  if (inPane) {
    return (
      <details open={openInPane} className="group rounded-[12px] border border-line-soft bg-paper px-3 py-2">
        <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-bold">
          <span className="grid size-6 place-items-center rounded-[6px] bg-brand-soft text-brand">{icon}</span>
          {title}
        </summary>
        <div className="mt-2">{body}</div>
      </details>
    )
  }
  return (
    <Card className="flex flex-col gap-3 px-5 py-4">
      <h3 className="flex items-center gap-2 text-[0.9375rem] font-bold">
        <span className="grid size-7 place-items-center rounded-[8px] bg-brand-soft text-brand">{icon}</span>
        {title}
      </h3>
      {body}
    </Card>
  )
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** What the roadmaps of a framework say about its deadlines; nothing when they are not known. */
function DeadlineCounts({ overdue, dueSoon }: { overdue: number | null; dueSoon: number | null }) {
  if (overdue === null || dueSoon === null) return null
  return (
    <span>
      <strong className="text-ink">{plural(overdue, 'ação', 'ações')}</strong> em atraso ·{' '}
      <strong className="text-ink">{plural(dueSoon, 'ação', 'ações')}</strong> a vencer
    </span>
  )
}

function Coverage({ dashboard, roadmap }: { dashboard: ClientDashboard; roadmap?: { actions: FrameworkAction[]; frameworks: string[] } }) {
  if (dashboard.frameworks.length === 0) {
    return <p className="text-sm text-ink-soft">Aparece depois de a primeira avaliação ser validada.</p>
  }
  return (
    <ul className="flex flex-col gap-3" aria-label="Cobertura por regulamento">
      {dashboard.frameworks.map((f) => {
        const coverage = f.coverage
        const gaps = f.openGaps === null ? UNKNOWN : String(f.openGaps)
        const card = frameworkCards([f], roadmap?.actions, todayIso(), roadmap?.frameworks)[0]!
        return (
          <li key={f.framework} className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-sm font-semibold">{frameworkLabel(f.framework)}</span>
              <span className="text-lg font-extrabold">{coverageText(coverage)}</span>
            </div>
            {coverage !== null && (
              <div role="progressbar" aria-label={`Cobertura de ${frameworkLabel(f.framework)}`} aria-valuemin={0} aria-valuemax={100}
                aria-valuenow={coveragePercent(coverage)} className="h-2 overflow-hidden rounded-full bg-paper-deep">
                <div className="h-full rounded-full bg-brand" style={{ width: `${coveragePercent(coverage)}%` }} />
              </div>
            )}
            {card.total !== null && card.compliant !== null && (
              <p className="text-sm text-ink-soft">
                <strong className="text-ink">{card.compliant} de {card.total}</strong> controlos cumpridos
              </p>
            )}
            <p className="text-sm text-ink-soft">
              Medidas por cumprir: <strong className="text-ink">{gaps}</strong> · validada a {formatDate(f.validatedAt)}
            </p>
            {card.overdue !== null && (
              <p className="flex flex-wrap items-center gap-x-2 text-sm text-ink-soft">
                <DeadlineCounts overdue={card.overdue} dueSoon={card.dueSoon} />
                <Link to={sibling(card.to)} relative="path" className={linkClass}>Ver plano</Link>
              </p>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** Every framework's deadlines together, each one with its framework's title (`soc-cmm` deadlines are not NIS2's). */
function Deadlines({ actions }: { actions: FrameworkAction[] }) {
  const { overdue, upcoming } = deadlines(actions, todayIso())
  if (overdue.length === 0 && upcoming.length === 0) {
    return <p className="text-sm text-ink-soft">Não há prazos do plano de ação por cumprir.</p>
  }
  return (
    <div className="flex flex-col gap-3">
      {overdue.length > 0 && (
        <p className="flex items-center gap-2 text-sm">
          <Badge tone="dark">Em atraso</Badge>
          <span>{overdue.length === 1 ? `1 ação: ${overdue[0]!.title} · ${overdue[0]!.frameworkTitle}` : `${overdue.length} ações com o prazo ultrapassado`}</span>
        </p>
      )}
      {upcoming.length > 0
        ? (
          <ul className="flex flex-col gap-2.5" aria-label="Próximos prazos">
            {upcoming.map((action) => (
              <li key={action.id} className="flex items-start justify-between gap-3">
                <span className="flex min-w-0 flex-col">
                  <span className="text-sm">{action.title}</span>
                  <span className="text-[0.8125rem] text-ink-soft">{action.frameworkTitle}</span>
                </span>
                <span className="shrink-0 text-sm font-bold">{formatDate(action.dueOn)}</span>
              </li>
            ))}
          </ul>
        )
        : <p className="text-sm text-ink-soft">Não há outros prazos marcados.</p>}
    </div>
  )
}

function TopRisks({ risks }: { risks: Risk[] }) {
  if (risks.length === 0) return <p className="text-sm text-ink-soft">Ainda não há riscos registados.</p>
  return (
    <ul className="flex flex-col gap-2.5" aria-label="Riscos principais">
      {risks.map((r) => (
        <li key={r.id} className="flex items-start justify-between gap-3">
          <span className="min-w-0 text-sm">{riskTitle(r)}</span>
          <RiskBadge level={r.level} />
        </li>
      ))}
      <li><Link to={sibling('risks')} relative="path" className={linkClass}>Ver todos os riscos</Link></li>
    </ul>
  )
}

function Evidence({ dashboard }: { dashboard: ClientDashboard }) {
  if (dashboard.evidence.length === 0) {
    return (
      <div className="flex flex-col items-start gap-2 text-sm text-ink-soft">
        <p>Ainda não há verificações automáticas. Com uma integração ligada, a plataforma verifica algumas medidas sozinha.</p>
        <Link to={sibling('integrations')} relative="path" className={linkClass}>Ver integrações</Link>
      </div>
    )
  }
  return (
    <ul className="flex flex-col gap-3" aria-label="Verificações automáticas">
      {dashboard.evidence.map((e) => (
        <li key={e.provider} className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold">{providerLabel(e.provider)}</span>
            {e.notSatisfied > 0 ? <Badge tone="dark">{e.notSatisfied} com falhas</Badge> : <Badge tone="signal">Tudo em ordem</Badge>}
          </div>
          <p className="text-sm text-ink-soft">
            {e.satisfied} {e.satisfied === 1 ? 'verificação passou' : 'verificações passaram'} · última recolha a {formatDate(e.lastCollectedAt)}
          </p>
        </li>
      ))}
    </ul>
  )
}

function Consultant({ dashboard }: { dashboard: ClientDashboard }) {
  const consultant = dashboard.consultant
  if (!consultant) return <p className="text-sm text-ink-soft">Ainda não há um contacto disponível para a sua organização.</p>
  // All null: the identity provider did not answer, so who is assigned now is unknown. Never name anyone.
  if (consultant.name === null && consultant.email === null) {
    return <p className="text-sm text-ink-soft">Não foi possível obter o contacto neste momento. Tente de novo mais tarde.</p>
  }
  const { email, emergencyPhone } = consultant
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <Eyebrow>Quem acompanha a sua organização</Eyebrow>
      <p className="text-[0.9375rem] font-bold">{consultant.name ?? 'Nome por indicar'}</p>
      {/* FR34: only when the consultant's account has one; the e-mail is always the fallback. */}
      {emergencyPhone && (
        <p>
          Telefone de emergência: <a href={telHref(emergencyPhone)} className={linkClass}>{formatPhone(emergencyPhone)}</a>
        </p>
      )}
      {email
        ? <a href={`mailto:${email}`} className={linkClass}>{email}</a>
        : <p className="text-ink-soft">E-mail: {UNKNOWN}</p>}
    </div>
  )
}
