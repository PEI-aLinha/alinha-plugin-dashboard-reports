import { ShieldCheck } from 'lucide-react'
import { formatDate, useApiQuery, useInlineAssistant, useHost } from '@alinha/plugin-sdk'
import { Badge, Card, EmptyState, ErrorState, InlineAi, PageHeader, ProgressBar, SkeletonRows, usePaneMode } from '@alinha/ui'
import {
  percent, READINESS_PATH, READINESS_QUESTION, STATUS_LABEL, STATUS_TONE, stepText,
  type AuditReadiness, type ReadinessFramework,
} from './readiness'

const FRAMEWORK_TITLE: Record<string, string> = {
  'nis2-qnrcs': 'NIS2 (QNRCS)',
  'essential-practices': 'Práticas essenciais de cibersegurança',
  'soc-cmm': 'Maturidade do SOC (SOC-CMM)',
}

/**
 * "Pronto para auditoria": how close each framework is, what the platform checks by itself and what the team still has
 * to do, with the next steps in order. Every figure is the Compliance Engine's or the roadmap's; the AI summary under the
 * title only words them (RNF05) and never changes a status.
 */
export function AuditReadinessPage() {
  const readiness = useApiQuery<AuditReadiness>(['dashboard-reports', 'audit-readiness'], READINESS_PATH)
  const { can } = useHost()
  const ai = useInlineAssistant()
  const inPane = usePaneMode()
  const header = (
    <PageHeader
      title="Pronto para auditoria"
      subtitle="O que a plataforma já verifica sozinha, o que falta à equipa e por onde começar."
    />
  )

  if (readiness.isPending) return <>{header}<SkeletonRows rows={4} label="A carregar a prontidão…" /></>
  if (readiness.isError) return <>{header}<ErrorState error={readiness.error} onRetry={() => void readiness.refetch()} /></>

  const data = readiness.data
  if (data.frameworks.length === 0) {
    return (
      <>
        {header}
        <EmptyState icon={<ShieldCheck className="size-5" aria-hidden />} title="Ainda não há avaliação validada">
          Assim que a avaliação for concluída e validada pela equipa de consultoria, vê aqui o quão perto está de uma auditoria.
        </EmptyState>
      </>
    )
  }

  if (inPane) return <PaneReadiness data={data} />

  return (
    <>
      {header}
      {can('conversation', 'write') && <InlineAi className="mb-6" label="Resumir com IA" question={READINESS_QUESTION} {...ai} />}
      <ul aria-label="Referenciais" className={`mb-8 grid gap-4 ${data.frameworks.length > 1 ? 'md:grid-cols-2' : ''}`}>
        {data.frameworks.map((f) => <li key={f.framework}><FrameworkCard framework={f} /></li>)}
      </ul>
      <NextSteps steps={data.steps} />
      <section aria-labelledby="readiness-detail" className="mt-8">
        <h2 id="readiness-detail" className="section-title mb-3">Em números</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <SystemCard system={data.system} />
          <TeamCard team={data.team} />
        </div>
      </section>
    </>
  )
}

function FrameworkCard({ framework }: { framework: ReadinessFramework }) {
  return (
    <Card className="flex flex-col gap-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="section-title">{FRAMEWORK_TITLE[framework.framework] ?? framework.framework}</h2>
        <Badge tone={STATUS_TONE[framework.status]}>{STATUS_LABEL[framework.status]}</Badge>
      </div>
      <p className="text-[1.75rem] font-bold leading-none">{percent(framework.coverage)}</p>
      {framework.coverage !== null && <ProgressBar value={Math.round(framework.coverage * 100)} max={100} label={`Cobertura de ${FRAMEWORK_TITLE[framework.framework] ?? framework.framework}`} />}
      <p className="text-[0.8125rem] text-ink-soft">
        {framework.openGaps === null ? 'Lacunas ainda desconhecidas' : framework.openGaps === 1 ? '1 lacuna por fechar' : `${framework.openGaps} lacunas por fechar`}
        {framework.evaluatedControls !== null && ` · ${framework.evaluatedControls} controlos avaliados`}
      </p>
    </Card>
  )
}

function SystemCard({ system }: { system: AuditReadiness['system'] }) {
  return (
    <Card className="flex flex-col gap-2 p-5">
      <h3 className="text-[0.8125rem] font-semibold uppercase tracking-wide text-ink-soft">A plataforma verifica sozinha</h3>
      <p className="text-[0.9375rem]">
        <span className="font-bold">{system.checksPassing}</span> verificações a passar ·{' '}
        <span className="font-bold">{system.checksFailing}</span> a falhar
      </p>
      <p className="text-[0.8125rem] text-muted">Repositórios de código e superfície externa, na última recolha.</p>
    </Card>
  )
}

function TeamCard({ team }: { team: AuditReadiness['team'] }) {
  return (
    <Card className="flex flex-col gap-2 p-5">
      <h3 className="text-[0.8125rem] font-semibold uppercase tracking-wide text-ink-soft">A equipa ainda tem de</h3>
      <p className="text-[0.9375rem]">
        <span className="font-bold">{team.openGaps}</span> lacunas por fechar ·{' '}
        <span className="font-bold">{team.overdueActions}</span> ações em atraso
      </p>
      <p className="text-[0.8125rem] text-muted">
        {team.nextDueOn ? `Próximo prazo: ${formatDate(team.nextDueOn)}` : 'Sem prazos marcados no plano.'}
      </p>
    </Card>
  )
}

function NextSteps({ steps }: { steps: AuditReadiness['steps'] }) {
  if (steps.length === 0) {
    return <p className="text-[0.9375rem] text-ink-soft">Nada em falta: está tudo em ordem para a avaliação.</p>
  }
  return (
    <section aria-labelledby="readiness-steps">
      <h2 id="readiness-steps" className="section-title mb-3">Por onde começar</h2>
      <ol className="flex flex-col gap-2">
        {steps.map((step, i) => (
          <li key={step.kind}
            className={i === 0
              ? 'flex items-center gap-4 rounded-[14px] border border-brand bg-brand-soft/40 px-5 py-4 text-[1.0625rem] font-semibold'
              : 'flex items-center gap-4 rounded-[12px] border border-line-soft bg-paper px-5 py-3 text-[0.9375rem] text-ink-soft'}>
            <span aria-hidden className={i === 0
              ? 'grid size-8 shrink-0 place-items-center rounded-full bg-brand text-[0.9375rem] font-bold text-white'
              : 'grid size-7 shrink-0 place-items-center rounded-full border border-line-soft text-[0.8125rem] font-bold text-muted'}>{i + 1}</span>
            <span>{stepText(step)}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}

/**
 * Beside the chat: one line per framework (name, percent, open gaps), then the next steps as plain rows. The two
 * "em números" cards repeat the same figures, so they are behind one disclosure.
 */
function PaneReadiness({ data }: { data: AuditReadiness }) {
  return (
    <div className="flex flex-col gap-3">
      <ul aria-label="Referenciais" className="flex flex-col divide-y divide-line-soft rounded-[10px] border border-line-soft">
        {data.frameworks.map((f) => <li key={f.framework}><FrameworkLine framework={f} /></li>)}
      </ul>
      {data.steps.length === 0 ? (
        <p className="text-sm text-ink-soft">Nada em falta: está tudo em ordem para a avaliação.</p>
      ) : (
        <ol aria-label="Por onde começar" className="flex flex-col divide-y divide-line-soft rounded-[10px] border border-line-soft">
          {data.steps.map((step, i) => (
            <li key={step.kind} className={`flex items-center gap-2.5 px-3 py-2 text-sm ${i === 0 ? 'bg-brand-soft/40 font-semibold' : 'text-ink-soft'}`}>
              <span aria-hidden className="grid size-5 shrink-0 place-items-center rounded-full border border-line-soft text-xs font-bold">{i + 1}</span>
              <span>{stepText(step)}</span>
            </li>
          ))}
        </ol>
      )}
      <details className="text-sm">
        <summary className="cursor-pointer font-semibold text-ink-soft">Em números</summary>
        <p className="mt-2">
          <strong>{data.system.checksPassing}</strong> verificações a passar · <strong>{data.system.checksFailing}</strong> a falhar
        </p>
        <p className="mt-1">
          {data.team.nextDueOn ? `Próximo prazo: ${formatDate(data.team.nextDueOn)}` : 'Sem prazos marcados no plano.'}
        </p>
      </details>
    </div>
  )
}

function FrameworkLine({ framework }: { framework: ReadinessFramework }) {
  const gaps = framework.openGaps === null ? 'lacunas desconhecidas' : framework.openGaps === 1 ? '1 lacuna' : `${framework.openGaps} lacunas`
  return (
    <div className="flex flex-col gap-1.5 px-3 py-2">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="font-bold">{FRAMEWORK_TITLE[framework.framework] ?? framework.framework}</span>
        <span><strong>{percent(framework.coverage)}</strong> · {gaps}</span>
      </div>
      {framework.coverage !== null && (
        <ProgressBar value={Math.round(framework.coverage * 100)} max={100} label={`Cobertura de ${FRAMEWORK_TITLE[framework.framework] ?? framework.framework}`} />
      )}
    </div>
  )
}
