/**
 * The consultant's steps for one client once the assessment is submitted (dashboard-reports#21), as the prototype's
 * client overview lists them: risks on the critical assets, the high risks linked to roadmap actions (risk-assets#6),
 * then the validation. Pure functions over what the risk-assets and assessment plugins answer, so each case is easy
 * to test; the page only turns them into links. Paths are relative to the client's consultant area
 * (`/portfolio/:org/<path>`).
 */
import type { HomeState } from './homeState'

export type RiskLevel = 'low' | 'medium' | 'high'

/** What a step needs from one risk of `GET /risk-assets/risks`. */
export interface RiskFact {
  assetId: string | null
  level: RiskLevel
  actionIds: readonly string[]
}

export interface ConsultantFacts {
  state: HomeState | null
  /** Ids of the client's assets of high criticality; null without `asset:read`, while loading or after a failure. */
  criticalAssets: readonly string[] | null
  /** The register; null without `risk:read`, while loading or after a failure. */
  risks: { items: readonly RiskFact[]; complete: boolean } | null
}

export interface ConsultantStep {
  id: string
  label: string
  hint?: string
  /** A short figure, still shown once the step is done. */
  meta?: string
  done: boolean
  action?: { label: string; to: string }
}

export const RISKS_PATH_IN_AREA = 'risks'

/** The steps apply once the client has submitted: before that, the overview's card says what the client is doing. */
const reviewing = (state: HomeState | null): state is Extract<HomeState, { kind: 'waiting' | 'validated' }> =>
  state?.kind === 'waiting' || state?.kind === 'validated'

function criticalAssetsHint(total: number, covered: number): string {
  if (total === 0) return 'Ainda não há ativos de criticidade alta no inventário.'
  if (total === 1) return covered ? 'O ativo de criticidade alta já tem riscos.' : 'O ativo de criticidade alta ainda não tem riscos.'
  return `${covered} de ${total} ativos de criticidade alta já têm riscos.`
}

/**
 * The steps the consultant can see. Each one only when its source can be read: without `risk:read` neither risk
 * step shows, and nothing shows before the client submits.
 */
export function consultantSteps(facts: ConsultantFacts): ConsultantStep[] {
  const { state, criticalAssets, risks } = facts
  if (!reviewing(state)) return []
  const steps: ConsultantStep[] = []

  if (criticalAssets && risks) {
    const uncovered = criticalAssets.filter((id) => !risks.items.some((r) => r.assetId === id))
    const covered = criticalAssets.length - uncovered.length
    steps.push({
      id: 'critical-assets',
      label: 'Registar riscos sobre os ativos críticos',
      hint: criticalAssetsHint(criticalAssets.length, covered),
      // Without critical assets there is nothing to cover: a register with risks is enough.
      done: criticalAssets.length > 0 ? uncovered.length === 0 : risks.items.length > 0,
      action: { label: 'Registar risco', to: uncovered[0] ? `${RISKS_PATH_IN_AREA}?new=1&asset=${uncovered[0]}` : `${RISKS_PATH_IN_AREA}?new=1` },
    })
  }

  if (risks) {
    const high = risks.items.filter((r) => r.level === 'high')
    const linked = high.filter((r) => r.actionIds.length > 0).length
    steps.push({
      id: 'link-high-risks',
      label: 'Ligar os riscos altos a ações do roadmap',
      hint: 'As ações ligadas sobem de prioridade.',
      meta: high.length > 0 ? `${linked} de ${high.length} ${high.length === 1 ? 'ligado' : 'ligados'}` : undefined,
      // No high risk yet: nothing is linked, so the step stays open. Part of the register only: a risk on a page not
      // read may be unlinked, so never done.
      done: high.length > 0 && linked === high.length && risks.complete,
      action: { label: 'Abrir riscos', to: RISKS_PATH_IN_AREA },
    })
  }

  steps.push({
    id: 'validate',
    label: 'Validar o roadmap',
    hint: 'Depois disto o cliente vê os resultados, o plano de ação e os riscos.',
    done: state.kind === 'validated',
  })
  return steps
}
