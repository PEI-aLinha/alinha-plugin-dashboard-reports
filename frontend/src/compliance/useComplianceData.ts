import { useQueries } from '@tanstack/react-query'
import { ApiError, useApiQuery, useHost } from '@alinha/plugin-sdk'
import {
  roadmapPath,
  ROADMAPS_PATH,
  SUMMARY_PATH,
  TOP_RISKS_PATH,
  type ClientDashboard,
  type FrameworkAction,
  type Risk,
  type Roadmap,
  type RoadmapSummary,
} from './compliance'

const KEY = ['dashboard-reports', 'compliance'] as const

/** Who reads the dashboard: the client on their home, or the consultant on the client's overview. */
export type Audience = 'client' | 'consultant'

/**
 * "Nothing to show", not a failure: 403 (the role cannot read it, even if the session said otherwise), 404 (no
 * roadmap yet) or 409 (register closed until validation).
 */
export const notThereYet = (error: unknown) => error instanceof ApiError && [403, 404, 409].includes(error.status)

/**
 * The deadlines of every framework's current roadmap together (one roadmap per framework, assessment#6): the list,
 * then each roadmap. With [validatedOnly], always for the client: nothing reaches them before the consultant approves
 * it, as with the coverage card. A roadmap gone between the two reads (404) has no deadlines; any other failure fails the
 * card.
 */
export function useDeadlineActions(enabled: boolean, validatedOnly: boolean) {
  const { api } = useHost()
  const list = useApiQuery<RoadmapSummary[]>([...KEY, 'roadmaps'], ROADMAPS_PATH, { enabled })
  const shown = (list.data ?? []).filter((r) => !validatedOnly || r.validated)
  const roadmaps = useQueries({
    queries: shown.map(({ framework }) => {
      const path = roadmapPath(framework)
      return {
        queryKey: [...KEY, 'roadmap', path],
        queryFn: ({ signal }: { signal: AbortSignal }) => api<Roadmap>(path, { signal }),
      }
    }),
  })
  const failed = roadmaps.filter((r) => r.isError && !notThereYet(r.error))
  const done = list.data !== undefined && roadmaps.every((r) => !r.isPending || r.isError)
  const data: { actions: FrameworkAction[]; frameworks: string[] } | undefined = done
    ? {
        frameworks: shown.map((r) => r.framework),
        actions: roadmaps.flatMap((r, i) => (r.data?.actions ?? []).map((a) => ({ ...a, frameworkTitle: shown[i]!.frameworkTitle, framework: shown[i]!.framework }))) }
    : undefined
  return {
    data,
    isPending: list.isPending || !done,
    isError: (list.isError && !notThereYet(list.error)) || failed.length > 0,
    refetch: () => (list.isError ? list.refetch() : Promise.all(failed.map((r) => r.refetch()))),
    missing: !enabled || notThereYet(list.error) || (list.data !== undefined && shown.length === 0),
  }
}

/**
 * The dashboard's three sources (dashboard-reports#4), each with its own permission, so one that fails or is not
 * granted never hides the others: this plugin's summary, the assessment's roadmaps and Risk & Assets' register.
 */
export function useComplianceData(audience: Audience) {
  const { can } = useHost()
  const summary = useApiQuery<ClientDashboard>([...KEY, 'summary'], SUMMARY_PATH, { enabled: can('dashboard', 'read') })
  const roadmap = useDeadlineActions(can('roadmap', 'read'), audience === 'client')
  const risks = useApiQuery<{ items: Risk[] }>([...KEY, 'risks'], TOP_RISKS_PATH, { enabled: can('risk', 'read') })
  return {
    summary,
    roadmap,
    risks: { ...risks, missing: !can('risk', 'read') || notThereYet(risks.error) },
  }
}
