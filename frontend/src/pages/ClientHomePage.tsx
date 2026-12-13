import { Link } from 'react-router'
import { Mail, Phone } from 'lucide-react'
import { formatDate, useHost } from '@alinha/plugin-sdk'
import { buttonClass, ErrorState, HighlightCard, Note, PageHeader, ProgressBar, SkeletonRows, usePaneMode } from '@alinha/ui'
import { PageAi, type AiQuestion } from '../PageAi'
import { ComplianceOverview } from '../compliance/ComplianceOverview'
import { clientHero, clientSteps, clientSubtitle, type ClientFacts, type ClientHero } from '../home/clientHome'
import { NIS2_LABEL, type ScopeSummary } from '../home/homeState'
import { useClientHomeData, type Consultant } from '../home/useClientHomeData'
import { GettingStartedCard } from '../home/GettingStartedCard'
import { SurfaceResults } from '../home/SurfaceResults'
import { isMonitored, useSurface } from '../home/useSurface'
import { useClientWeek } from '../week/useWeekSources'
import { WeekCard } from '../week/WeekCard'
import { endSentence } from '../home/text'
import { useHomeData } from '../home/useHomeData'
import { formatPhone, telHref } from '../phone'

const AI_QUESTIONS: readonly [AiQuestion, ...AiQuestion[]] = [
  { label: 'Resumir a situação com IA', question: 'Resume-me, em poucas frases e em linguagem simples, como está a cibersegurança da minha organização neste momento.' },
  { label: 'O que faço primeiro?', question: 'O que devo fazer primeiro na minha organização para melhorar a cibersegurança e porquê?' },
]

/** Paths relative to the home page (`…/:org/dashboard`). */
const sibling = (path: string) => `../${path}`

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name

const contextLink = 'font-bold text-ink underline decoration-line-soft underline-offset-4 hover:decoration-brand'
const quietHeroLink = 'text-[0.9375rem] font-bold text-white underline decoration-white/40 underline-offset-4 hover:decoration-white'
const contactLink = 'flex items-center gap-1.5 font-semibold text-brand hover:underline'

function Hero({ hero, inPane }: { hero: ClientHero; inPane: boolean }) {
  // As in the prototype: a button only when the assessment is the next thing to do, otherwise a quiet link.
  const action = (
    <Link to={sibling(hero.action.to)} relative="path" className={hero.primary ? buttonClass({ variant: 'inverse' }) : quietHeroLink}>
      {hero.action.label}
    </Link>
  )
  if (inPane) {
    // Beside the chat: a strip with the state, the progress and the one button; the detail line is left out.
    return (
      <section aria-label={hero.title} className="flex flex-col gap-2 rounded-[14px] bg-brand-deep px-4 py-3 text-white">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-extrabold">{hero.title}</h2>
            <p className="text-xs font-semibold text-signal-soft">{hero.eyebrow}</p>
          </div>
          {action}
        </div>
        {hero.progress && (
          <ProgressBar value={hero.progress.answered} max={hero.progress.total || 1} label="Progresso da avaliação" track="dark" />
        )}
      </section>
    )
  }
  return (
    <HighlightCard eyebrow={hero.eyebrow} title={hero.title} action={action}>
      {hero.progress && (
        <ProgressBar value={hero.progress.answered} max={hero.progress.total || 1} label="Progresso da avaliação" track="dark"
          className="mb-3 max-w-[420px]" />
      )}
      {hero.detail}
    </HighlightCard>
  )
}

function Nis2({ scope }: { scope: ScopeSummary }) {
  let source = 'Fica a saber depois de responder às perguntas de âmbito.'
  if (scope.nis2?.official) source = scope.actDate ? `Oficial · CNCS · Ato de ${formatDate(scope.actDate)}` : 'Oficial · CNCS'
  else if (scope.nis2) source = 'Sugestão indicativa · aguarda o CNCS'
  return (
    <div className="flex flex-col gap-1">
      <h2 className="text-sm font-bold text-ink-soft">Enquadramento NIS2</h2>
      <p>
        <Link to={sibling('organization/scope')} relative="path" className={contextLink}>
          {scope.nis2 ? NIS2_LABEL[scope.nis2.classification] : '—'}
        </Link>
      </p>
      <p className="text-sm text-ink-soft">{source}</p>
    </div>
  )
}

/** The consulting team (organization#36), inline as the prototype's consultant card, until the dashboard shows it. */
function Consultants({ consultants }: { consultants: Consultant[] }) {
  // All null: the identity provider did not answer. Never name anyone then.
  const known = consultants.filter((c) => c.name !== null || c.email !== null)
  return (
    <div className="flex flex-col gap-1">
      <h2 className="text-sm font-bold text-ink-soft">A equipa de consultoria</h2>
      {known.length === 0 ? (
        <p className="text-sm text-ink-soft">
          {consultants.length === 0
            ? 'A atribuir. Recebe um e-mail quando houver alguém atribuído.'
            : 'Não foi possível obter o contacto neste momento. Tente de novo mais tarde.'}
        </p>
      ) : known.map((c) => (
        <div key={c.email ?? c.name} className="flex flex-col gap-1">
          <p className="font-bold">{c.name ?? 'Nome por indicar'} <span className="font-normal text-ink-soft">· Consultoria aLinha</span></p>
          <address className="flex flex-wrap gap-x-5 gap-y-1 text-sm not-italic">
            {c.email && <a href={`mailto:${c.email}`} className={contactLink}><Mail className="size-4 shrink-0" aria-hidden />{c.email}</a>}
            {c.emergencyPhone && (
              <a href={telHref(c.emergencyPhone)} className={contactLink}>
                <Phone className="size-4 shrink-0" aria-hidden />{formatPhone(c.emergencyPhone)}
                <span className="font-normal text-ink-soft">· também para emergências</span>
              </a>
            )}
          </address>
        </div>
      ))}
    </div>
  )
}

/**
 * Client area home page (`/org/:org/dashboard`), as the prototype draws it (dashboard-reports#22): the scope note,
 * where the assessment is, what to do next and the context. Once an assessment is validated, the compliance
 * dashboard (#4) follows the checklist and carries the contact itself.
 */
export function ClientHomePage() {
  const { user, organization, can } = useHost()
  const data = useHomeData()
  const extras = useClientHomeData()
  const { monitoring } = useSurface()
  const inPane = usePaneMode()
  const week = useClientWeek(data)
  const header = (subtitle: string) => <PageHeader title={user ? `Olá, ${firstName(user.name)}` : 'Início'} subtitle={subtitle} />
  const fallbackSubtitle = organization ? endSentence(`O ponto de situação de ${organization.name}`) : clientSubtitle(null)

  if (data.error) return <>{header(fallbackSubtitle)}<ErrorState error={data.error} onRetry={data.refetch} /></>
  if (data.isPending || !data.scope) return <>{header(fallbackSubtitle)}<SkeletonRows rows={3} label="A carregar o ponto de situação…" /></>

  const facts: ClientFacts = {
    scopeAnswered: data.scope.answered,
    state: data.state,
    latest: data.latest,
    validated: data.validated,
    assets: extras.assets,
    analysts: extras.analysts,
    pending: extras.pending,
    surfaceActive: monitoring.data ? isMonitored(monitoring.data) : null,
    mayActivate: can('external-surface', 'activate'),
    surfacePaused: monitoring.data?.lastError === 'domain_changed',
  }
  const hero = clientHero(facts)
  const showDashboard = data.validated && can('dashboard', 'read')
  const steps = clientSteps(facts)

  return (
    <>
      {header(data.state ? clientSubtitle(data.state) : fallbackSubtitle)}
      <PageAi questions={AI_QUESTIONS} />
      {!data.scope.answered && (
        <Note>
          Responda às perguntas de âmbito para saber que leis se aplicam à empresa.{' '}
          <Link to={sibling('organization/scope')} relative="path" className="underline underline-offset-2">Responder agora</Link>
        </Note>
      )}
      {hero && <Hero hero={hero} inPane={inPane} />}
      <WeekCard actions={week.actions.map((a) => ({ ...a, to: sibling(a.to), assignTo: sibling(a.assignTo) }))} automatic={week.automatic} isPending={week.isPending}
        failed={week.failed} onRetry={week.retry} />
      {/* Once every step is done the list has nothing left to say. */}
      {steps.some((s) => !s.done) && <GettingStartedCard steps={steps} />}
      {showDashboard ? <ComplianceOverview /> : <SurfaceResults />}
      {/* Context (scope and contact) is reference, not work: left out beside the chat. */}
      {!inPane && (
        <section aria-label="Contexto"
          className="grid gap-x-10 gap-y-4 border-t border-line-soft pt-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <Nis2 scope={data.scope} />
          {!showDashboard && extras.consultants && <Consultants consultants={extras.consultants} />}
        </section>
      )}
    </>
  )
}
