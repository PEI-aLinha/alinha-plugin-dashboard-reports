import { Link } from 'react-router'
import type { components } from '@alinha/api-client'
import { useApiQuery, useHost } from '@alinha/plugin-sdk'
import { buttonClass, NextSteps } from '@alinha/ui'
import { consultantSteps } from './consultantSteps'
import { useHomeData } from './useHomeData'

type Schemas = components['schemas']
type Asset = Pick<Schemas['Asset'], 'id'>
type Risk = Pick<Schemas['Risk'], 'assetId' | 'level' | 'actionIds'>

const KEY = ['dashboard-reports', 'consultant-steps'] as const
/** The contract's largest page. An SME has far fewer critical assets and risks than this. */
export const CRITICAL_ASSETS_PATH = '/risk-assets/assets?criticality=high&page=0&pageSize=100'
export const RISKS_PATH = '/risk-assets/risks?page=0&pageSize=100'
/** The register is read once for the steps and the week's list. */
export const RISKS_QUERY_KEY = [...KEY, 'risks'] as const

/**
 * The client's critical assets and risk register, each under its own permission and only once the client has
 * submitted (before that the steps do not show). One that is not granted, still loading or failed leaves its step
 * out: it never hides the page.
 */
function useStepSources(reviewing: boolean) {
  const { can } = useHost()
  const assets = useApiQuery<{ items: Asset[]; total: number }>([...KEY, 'critical-assets'], CRITICAL_ASSETS_PATH, {
    enabled: reviewing && can('asset', 'read'),
  })
  const risks = useApiQuery<{ items: Risk[]; total: number }>(RISKS_QUERY_KEY, RISKS_PATH, {
    enabled: reviewing && can('risk', 'read'),
  })
  return {
    criticalAssets: assets.data
      ? { ids: assets.data.items.map((a) => a.id), complete: assets.data.total <= assets.data.items.length }
      : null,
    risks: risks.data
      ? { items: risks.data.items, complete: risks.data.total <= risks.data.items.length }
      : null,
  }
}

/**
 * "Passos para este cliente" on the consultant's overview of one client (dashboard-reports#21, prototype's
 * `ClientOverviewPage`): what is left between the client's submission and the validated roadmap.
 */
export function ConsultantNextSteps() {
  const { state } = useHomeData()
  const sources = useStepSources(state?.kind === 'waiting' || state?.kind === 'validated')
  const steps = consultantSteps({ state, ...sources }).map(({ action, ...step }) => ({
    ...step,
    action: action && (
      <Link to={`../${action.to}`} relative="path" className={buttonClass({ variant: 'secondary', size: 'sm' })}>{action.label}</Link>
    ),
  }))
  if (steps.length === 0) return null
  return <NextSteps title="Passos para este cliente" steps={steps} />
}
