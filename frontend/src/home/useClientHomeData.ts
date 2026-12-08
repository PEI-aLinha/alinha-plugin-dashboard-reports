import type { components } from '@alinha/api-client'
import { useApiQuery, useHost } from '@alinha/plugin-sdk'
import { pendingQuestions, riskSummary, type PendingQuestions, type RiskSummary } from './clientHome'

type Schemas = components['schemas']
type Member = Pick<Schemas['Member'], 'id' | 'name' | 'role'>
type Task = Pick<Schemas['Task'], 'assigneeId' | 'type' | 'status'>
type Risk = Pick<Schemas['Risk'], 'level' | 'treatment'>
export type Consultant = Pick<Schemas['OrganizationConsultant'], 'name' | 'email' | 'emergencyPhone'>

const KEY = ['dashboard-reports', 'home'] as const
/** Only the total matters: the smallest page. */
export const ASSETS_COUNT_PATH = '/risk-assets/assets?page=0&pageSize=1'
export const MEMBERS_PATH = '/organization/members'
export const TASKS_PATH = '/organization/tasks'
export const CONSULTANTS_PATH = '/organization/consultants'
/** The contract's largest page: an SME's register is far under it, and the summary needs every risk. */
export const RISKS_PATH = '/risk-assets/risks?page=0&pageSize=100'

export interface ClientHomeExtras {
  /** Null when not granted, still loading or failed: the checklist then leaves the step out. */
  assets: number | null
  analysts: number | null
  pending: PendingQuestions[]
  /** Undefined while loading or when not granted; an empty list when nobody is assigned yet. */
  consultants: Consultant[] | undefined
  /** The register in one line, once validated; null before, without `risk:read`, empty or failed. */
  risks: RiskSummary | null
}

/**
 * What the client home adds to the scope and the assessments (dashboard-reports#22): the assets, the team, the
 * delegated questions and who follows the organization, each from its plugin's API and under its own permission.
 * These only enrich the page: one that is not granted or fails leaves its part out and never hides the rest.
 */
/** [validated]: the register opens to the client only after validation (409 before): it is not asked for until then. */
export function useClientHomeData(validated: boolean): ClientHomeExtras {
  const { can } = useHost()
  const assets = useApiQuery<{ total: number }>([...KEY, 'assets-count'], ASSETS_COUNT_PATH, { enabled: can('asset', 'read') })
  const members = useApiQuery<Member[]>([...KEY, 'members'], MEMBERS_PATH, { enabled: can('member', 'read') })
  const tasks = useApiQuery<Task[]>([...KEY, 'tasks'], TASKS_PATH, { enabled: can('task', 'manage') })
  const consultants = useApiQuery<Consultant[]>([...KEY, 'consultants'], CONSULTANTS_PATH, {
    enabled: can('organization-summary', 'read'),
  })

  const risks = useApiQuery<{ items: Risk[] }>([...KEY, 'risks'], RISKS_PATH, { enabled: validated && can('risk', 'read') })

  const names = new Map((members.data ?? []).map((m) => [m.id, m.name] as const))
  return {
    assets: assets.data?.total ?? null,
    analysts: members.data ? members.data.filter((m) => m.role === 'analyst').length : null,
    pending: tasks.data ? pendingQuestions(tasks.data, names) : [],
    consultants: consultants.data,
    risks: risks.data ? riskSummary(risks.data.items) : null,
  }
}
