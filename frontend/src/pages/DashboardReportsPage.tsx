import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { ArrowRight, CheckCircle2, ClipboardCheck, Clock, Compass, ListTodo } from 'lucide-react'
import { formatDate, useHost } from '@alinha/plugin-sdk'
import { Badge, buttonClass, Card, ErrorState, Eyebrow, PageHeader, SkeletonRows } from '@alinha/ui'
import { NIS2_LABEL, type HomeState, type ScopeSummary } from '../home/homeState'
import { useHomeData } from '../home/useHomeData'
import { ComplianceOverview } from '../compliance/ComplianceOverview'
import { ConsultantNextSteps } from '../home/ConsultantNextSteps'

/** Paths relative to the home page (`…/:org/dashboard`). */
const sibling = (path: string) => `../${path}`

interface Step {
  icon: ReactNode
  eyebrow: string
  title: string
  body: ReactNode
  action?: { label: string; to: string }
}

const assessmentIcon = <ClipboardCheck className="size-5" aria-hidden />

/** The client's next step for each state (dashboard-reports#22). */
function clientStep(state: HomeState): Step {
  switch (state.kind) {
    case 'scope':
      return {
        icon: <Compass className="size-5" aria-hidden />,
        eyebrow: 'Primeiro passo',
        title: 'Responda às perguntas de âmbito',
        body: 'Com elas ficamos a saber que regulamentos se aplicam à sua organização e a que nível. Demora poucos minutos.',
        action: { label: 'Responder ao âmbito', to: sibling('organization/scope') },
      }
    case 'start':
      return {
        icon: assessmentIcon,
        eyebrow: 'Próximo passo',
        title: 'Comece a avaliação',
        body: 'Responda às perguntas sobre as medidas de cibersegurança que já tem. Pode guardar e continuar depois.',
        action: { label: 'Começar avaliação', to: sibling('assessment') },
      }
    case 'in-progress':
      return {
        icon: assessmentIcon,
        eyebrow: 'Avaliação em curso',
        title: `${state.progress.answered} de ${state.progress.total} perguntas respondidas`,
        body: <Progress answered={state.progress.answered} total={state.progress.total} />,
        action: { label: 'Continuar avaliação', to: sibling('assessment') },
      }
    case 'waiting':
      return {
        icon: <Clock className="size-5" aria-hidden />,
        eyebrow: 'Avaliação submetida',
        title: 'A aguardar validação',
        body: `Submeteu a avaliação a ${formatDate(state.updatedAt)}. Os resultados e o plano de ação estão a ser revistos; avisamos quando estiverem prontos.`,
      }
    case 'validated':
      return {
        icon: <CheckCircle2 className="size-5" aria-hidden />,
        eyebrow: 'Avaliação validada',
        title: 'O seu plano de ação está pronto',
        body: `A avaliação foi validada a ${formatDate(state.updatedAt)}. Veja os riscos e as ações recomendadas.`,
        action: { label: 'Ver riscos', to: sibling('risks') },
      }
  }
}

/** The consultant's view of the same state, for one client. */
function consultantStep(state: HomeState): Step {
  switch (state.kind) {
    case 'scope':
      return {
        icon: <Compass className="size-5" aria-hidden />,
        eyebrow: 'Âmbito por responder',
        title: 'O cliente ainda não respondeu às perguntas de âmbito',
        body: 'Sem elas não se sabe que regulamentos se aplicam, e a avaliação não pode começar.',
      }
    case 'start':
      return {
        icon: assessmentIcon,
        eyebrow: 'Sem avaliação',
        title: 'O cliente ainda não começou a avaliação',
        body: 'O âmbito está respondido: o passo seguinte é o cliente começar a avaliação.',
      }
    case 'in-progress':
      return {
        icon: assessmentIcon,
        eyebrow: 'Avaliação em curso',
        title: `${state.progress.answered} de ${state.progress.total} perguntas respondidas`,
        body: <Progress answered={state.progress.answered} total={state.progress.total} />,
      }
    case 'waiting':
      return {
        icon: <Clock className="size-5" aria-hidden />,
        eyebrow: 'Validação pendente',
        title: 'O cliente submeteu a avaliação',
        body: `Submetida a ${formatDate(state.updatedAt)}. Reveja os resultados e valide o plano de ação.`,
        action: { label: 'Ver rastreabilidade', to: sibling('traceability') },
      }
    case 'validated':
      return {
        icon: <CheckCircle2 className="size-5" aria-hidden />,
        eyebrow: 'Avaliação validada',
        title: 'O plano de ação foi validado',
        body: `Validado a ${formatDate(state.updatedAt)}.`,
        action: { label: 'Ver riscos', to: sibling('risks') },
      }
  }
}

function Progress({ answered, total }: { answered: number; total: number }) {
  const percent = total ? Math.round((answered / total) * 100) : 0
  return (
    <div role="progressbar" aria-label="Progresso da avaliação" aria-valuemin={0} aria-valuemax={total} aria-valuenow={answered}
      className="h-2 w-full overflow-hidden rounded-full bg-paper-deep">
      <div className="h-full rounded-full bg-brand" style={{ width: `${percent}%` }} />
    </div>
  )
}

function StepCard({ step }: { step: Step }) {
  return (
    <Card className="flex flex-col gap-4 px-7 py-6 max-md:px-5">
      <div className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-[12px] bg-brand-soft text-brand">{step.icon}</span>
        <div className="min-w-0">
          <Eyebrow>{step.eyebrow}</Eyebrow>
          <h2 className="text-[1.125rem] font-extrabold leading-snug">{step.title}</h2>
        </div>
      </div>
      <div className="text-[0.9375rem] text-ink-soft">{step.body}</div>
      {step.action && (
        <Link to={step.action.to} relative="path" className={buttonClass({ className: 'self-start' })}>
          {step.action.label}<ArrowRight className="size-4" aria-hidden />
        </Link>
      )}
    </Card>
  )
}

function Nis2Card({ scope }: { scope: ScopeSummary }) {
  return (
    <Card className="flex flex-col gap-2 px-6 py-5">
      <Eyebrow as="h2">Classificação NIS2</Eyebrow>
      {scope.nis2 ? (
        <p className="flex flex-wrap items-center gap-2 text-[1rem] font-bold">
          {NIS2_LABEL[scope.nis2.classification]}
          <Badge tone={scope.nis2.official ? 'dark' : 'signal'}>{scope.nis2.official ? 'Oficial (CNCS)' : 'Indicativa'}</Badge>
        </p>
      ) : (
        <p className="text-[0.9375rem] text-ink-soft">Fica a saber depois de responder às perguntas de âmbito.</p>
      )}
    </Card>
  )
}

function HomeBody({ header, step, fallback, validated, children }: {
  header: ReactNode
  step: (state: HomeState) => Step
  fallback: Step
  /** What to show under the step once some assessment is validated (the compliance dashboard, #4). */
  validated?: ReactNode
  /** Under the step, whatever the state (the consultant's steps for the client, #21). */
  children?: ReactNode
}) {
  const data = useHomeData()
  if (data.error) return <>{header}<ErrorState error={data.error} onRetry={data.refetch} /></>
  if (data.isPending || !data.scope) return <>{header}<SkeletonRows rows={3} label="A carregar o ponto de situação…" /></>
  return (
    <>
      {header}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <StepCard step={data.state ? step(data.state) : fallback} />
        <Nis2Card scope={data.scope} />
      </div>
      {children}
      {data.validated && validated}
    </>
  )
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name

/** Client area home page (`/org/:org/dashboard`): where the organization is, and the next step (dashboard-reports#22). */
export function ClientHomePage() {
  const { user, organization, can } = useHost()
  const subtitle = organization ? `O ponto de situação de ${organization.name}.` : 'O ponto de situação da sua organização.'
  return (
    <HomeBody
      header={<PageHeader title={user ? `Olá, ${firstName(user.name)}` : 'Início'} subtitle={subtitle} />}
      step={clientStep}
      // The compliance dashboard (#4): the Designated Officer's, never an analyst's (no dashboard:read).
      validated={can('dashboard', 'read') ? <ComplianceOverview /> : undefined}
      fallback={{
        icon: <ListTodo className="size-5" aria-hidden />,
        eyebrow: 'O seu trabalho',
        title: 'Veja as tarefas que lhe atribuíram',
        body: 'As perguntas e os pedidos que lhe atribuírem aparecem nas suas tarefas.',
        action: { label: 'Ver as minhas tarefas', to: sibling('tasks') },
      }}
    />
  )
}

/** Consultant overview of one client (`/portfolio/:org/dashboard`): the client's state and what is pending. */
export function ConsultantOverviewPage() {
  const { organization, can } = useHost()
  const subtitle = organization ? `Ponto de situação de ${organization.name}.` : 'Ponto de situação deste cliente.'
  return (
    <HomeBody
      header={<PageHeader title="Visão geral" subtitle={subtitle} />}
      step={consultantStep}
      validated={can('dashboard', 'read') ? <ComplianceOverview audience="consultant" /> : undefined}
      fallback={{
        icon: assessmentIcon,
        eyebrow: 'Avaliação',
        title: 'Sem acesso à avaliação deste cliente',
        body: 'Sem acesso à avaliação não é possível mostrar o ponto de situação.',
      }}
    >
      <ConsultantNextSteps />
    </HomeBody>
  )
}
