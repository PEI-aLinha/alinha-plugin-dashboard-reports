import { ApiError, useApiQuery, useHost } from '@alinha/plugin-sdk'
import { ROADMAP_PATH, SUMMARY_PATH, TOP_RISKS_PATH, type ClientDashboard, type Risk, type Roadmap } from './compliance'

const KEY = ['dashboard-reports', 'compliance'] as const

/** A 404 (no roadmap yet) or 409 (register closed until validation) means "nothing to show", not a failure. */
const notThereYet = (error: unknown) => error instanceof ApiError && (error.status === 404 || error.status === 409)

/**
 * The dashboard's three sources (dashboard-reports#4), each with its own permission, so one that fails or is not
 * granted never hides the others: this plugin's summary, the assessment's roadmap and Risk & Assets' register.
 */
export function useComplianceData() {
  const { can } = useHost()
  const summary = useApiQuery<ClientDashboard>([...KEY, 'summary'], SUMMARY_PATH, { enabled: can('dashboard', 'read') })
  const roadmap = useApiQuery<Roadmap>([...KEY, 'roadmap'], ROADMAP_PATH, { enabled: can('roadmap', 'read') })
  const risks = useApiQuery<{ items: Risk[] }>([...KEY, 'risks'], TOP_RISKS_PATH, { enabled: can('risk', 'read') })
  return {
    summary,
    roadmap: { ...roadmap, missing: !can('roadmap', 'read') || notThereYet(roadmap.error) },
    risks: { ...risks, missing: !can('risk', 'read') || notThereYet(risks.error) },
  }
}
