import { ApiError, useApiQuery, useHost } from '@alinha/plugin-sdk'
import { ROADMAP_PATH, SUMMARY_PATH, TOP_RISKS_PATH, type ClientDashboard, type Risk, type Roadmap } from './compliance'

const KEY = ['dashboard-reports', 'compliance'] as const

/**
 * "Nothing to show", not a failure: 403 (the role cannot read it, even if the session said otherwise), 404 (no
 * roadmap yet) or 409 (register closed until validation).
 */
const notThereYet = (error: unknown) => error instanceof ApiError && [403, 404, 409].includes(error.status)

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
