import { useApiQuery, useHost } from '@alinha/plugin-sdk'
import type { components } from '@alinha/api-client'
import type { SurfaceEvidence } from './checks'

export type Monitoring = components['schemas']['ExternalSurfaceMonitoring']

export const MONITORING_PATH = '/external-surface/monitoring'
export const SURFACE_EVIDENCE_PATH = '/external-surface/evidence'
const KEY = ['dashboard-reports', 'surface'] as const
/** While a check runs, ask again every few seconds. */
const POLL_MS = 4000

/**
 * The external-surface checks of the current organization: whether they are on and what the last one found. These are
 * facts about its own systems, so the client sees them whatever the state of the assessment.
 */
export function useSurface() {
  const { can } = useHost()
  const enabled = can('external-surface', 'read')
  const monitoring = useApiQuery<Monitoring>([...KEY, 'monitoring'], MONITORING_PATH, {
    enabled,
    refetchInterval: (query) => (query.state.data?.status === 'PENDING' ? POLL_MS : false),
  })
  // The status is in the key: when a running check finishes, the results are read again.
  const evidence = useApiQuery<SurfaceEvidence[]>([...KEY, 'evidence', monitoring.data?.status ?? 'none'], SURFACE_EVIDENCE_PATH, {
    // Waits for the status first, and keeps the previous results while the new ones are read.
    enabled: enabled && !monitoring.isPending,
    placeholderData: (previous) => previous,
  })
  return { enabled, monitoring, evidence }
}

/** On, and checking the domain the organization has now (a changed domain pauses the checks, ADR 0009). */
export const isMonitored = (m: Pick<Monitoring, 'active' | 'lastError'>) => m.active && m.lastError !== 'domain_changed'
