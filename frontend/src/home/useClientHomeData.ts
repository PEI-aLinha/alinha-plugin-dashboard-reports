import type { components } from '@alinha/api-client'
import { useApiQuery, useHost } from '@alinha/plugin-sdk'
import { pendingQuestions, type PendingQuestions } from './clientHome'

type Schemas = components['schemas']
type Member = Pick<Schemas['Member'], 'id' | 'name' | 'role'>
type Task = Pick<Schemas['Task'], 'assigneeId' | 'type' | 'status'>
export type Consultant = Pick<Schemas['OrganizationConsultant'], 'name' | 'email' | 'emergencyPhone'>

const KEY = ['dashboard-reports', 'home'] as const
/** Only the total matters: the smallest page. */
export const ASSETS_COUNT_PATH = '/risk-assets/assets?page=0&pageSize=1'
export const MEMBERS_PATH = '/organization/members'
export const TASKS_PATH = '/organization/tasks'
export const TASKS_QUERY_KEY = [...KEY, 'tasks'] as const
export const CONSULTANTS_PATH = '/organization/consultants'

export interface ClientHomeExtras {
  /** Null when not granted, still loading or failed: the checklist then leaves the step out. */
  assets: number | null
  analysts: number | null
  pending: PendingQuestions[]
  /** Undefined while loading or when not granted; an empty list when nobody is assigned yet. */
  consultants: Consultant[] | undefined
}

/**
 * What the client home adds to the scope and the assessments (dashboard-reports#22): the assets, the team, the
 * delegated questions and who follows the organization, each from its plugin's API and under its own permission.
 * These only enrich the page: one that is not granted or fails leaves its part out and never hides the rest.
 */
export function useClientHomeData(): ClientHomeExtras {
  const { can } = useHost()
  const assets = useApiQuery<{ total: number }>([...KEY, 'assets-count'], ASSETS_COUNT_PATH, { enabled: can('asset', 'read') })
  const members = useApiQuery<Member[]>([...KEY, 'members'], MEMBERS_PATH, { enabled: can('member', 'read') })
  const tasks = useApiQuery<Task[]>(TASKS_QUERY_KEY, TASKS_PATH, { enabled: can('task', 'manage') })
  const consultants = useApiQuery<Consultant[]>([...KEY, 'consultants'], CONSULTANTS_PATH, {
    enabled: can('organization-summary', 'read'),
  })

  const names = new Map((members.data ?? []).map((m) => [m.id, m.name] as const))
  return {
    assets: assets.data?.total ?? null,
    analysts: members.data ? members.data.filter((m) => m.role === 'analyst').length : null,
    pending: tasks.data ? pendingQuestions(tasks.data, names) : [],
    consultants: consultants.data,
  }
}
