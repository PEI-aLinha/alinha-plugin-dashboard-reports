import type { AuditEventDto } from '@alinha/api-client'
import { SYSTEM_NAME, SYSTEM_SUBJECT } from '@alinha/plugin-sdk'

/**
 * Plain-language text for what the audit trail records. The audit trail stores codes (`organization.updated`,
 * `name`), so each one the platform writes today gets a Portuguese label here. Unknown codes fall back to a
 * generic text, so a new action never shows up as a raw code and never breaks the page.
 * When a plugin starts recording a new action, add its label here.
 */
const ACTIONS: Record<string, string> = {
  // Organization account and team (core.tenant)
  'tenant.provisioned': 'Criou a conta da organização',
  'tenant.consultant_assigned': 'Atribuiu um consultor à organização',
  'tenant.invitation-created': 'Convidou uma pessoa para a equipa',
  'tenant.invitation-revoked': 'Cancelou um convite',
  'tenant.invitation-accepted': 'Aceitou o convite e entrou na equipa',
  // alinha#269: the email already has an account in another organization, so the invitation was not sent.
  'tenant.invitation-refused': 'Tentou convidar alguém que já pertence a outra organização',
  'tenant.member-removed': 'Retirou uma pessoa da equipa',
  'tenant_secret.put': 'Guardou as credenciais de um fornecedor',
  'tenant_secret.delete': 'Apagou as credenciais de um fornecedor',
  // Background work the core sends to the workers (core.jobs, docs/jobs.md).
  'job.dispatched': 'Pediu uma tarefa automática',
  'job.completed': 'Concluiu uma tarefa automática',
  'job.retried': 'Uma tarefa automática falhou e vai ser repetida',
  'job.failed': 'Uma tarefa automática falhou',
  'job.dead': 'Uma tarefa automática não foi entregue',
  'job.timed_out': 'Uma tarefa automática demorou demasiado e parou',
  // Organization
  'organization.registered': 'Registou a organização',
  'organization.updated': 'Alterou os dados da organização',
  'organization.scope-answered': 'Respondeu às perguntas de âmbito',
  'organization.nis2-classification-changed': 'A classificação NIS2 mudou',
  'organization.qualification-registered': 'Registou a qualificação do CNCS',
  'organization.qualification-corrected': 'Corrigiu a qualificação do CNCS',
  'organization.task-assigned': 'Atribuiu uma tarefa',
  'organization.task-unassigned': 'Retirou uma tarefa',
  'organization.task-completed': 'Concluiu uma tarefa',
  'organization.task-cancelled': 'Cancelou uma tarefa',
  'organization.task-due-date-changed': 'Mudou o prazo de uma tarefa',
  'organization.task-reminded': 'Lembrou o responsável de uma tarefa',
  // Assessment
  'assessment.started': 'Começou a avaliação',
  'assessment.answer.saved': 'Respondeu a uma pergunta da avaliação',
  'assessment.submitted': 'Submeteu a avaliação',
  'assessment.evaluated': 'A avaliação foi analisada',
  'assessment.validate': 'Validou os resultados e o roadmap',
  // Roadmap (assessment plugin)
  'roadmap.generate': 'Preparou o roadmap a partir da avaliação',
  'roadmap.action.propose': 'Propôs uma nova ação para o roadmap',
  // Assets, critical services and risks
  'asset.created': 'Juntou um ativo',
  'asset.updated': 'Alterou um ativo',
  'asset.deleted': 'Apagou um ativo',
  'critical_service.created': 'Juntou um serviço crítico',
  'critical_service.updated': 'Alterou um serviço crítico',
  'critical_service.deleted': 'Apagou um serviço crítico',
  'risk.registered': 'Registou um risco',
  'risk.updated': 'Alterou um risco',
  // Notifications
  'email.queue': 'Enviou um email',
  'notification.create': 'Enviou um aviso na plataforma',
  'notification.read': 'Leu um aviso',
  'notification.read-all': 'Marcou todos os avisos como lidos',
  // Code repository
  'code-repository.app-install-started': 'Começou a ligar o repositório de código',
  'code-repository.app-install-refused': 'A ligação ao repositório de código foi recusada',
  'code-repository.connected': 'Ligou o repositório de código',
  'code-repository.reconfigured': 'Alterou a ligação ao repositório de código',
  'code-repository.disconnected': 'Desligou o repositório de código',
  'code-repository.assigned': 'Atribuiu a ligação do repositório a uma pessoa',
  'code-repository.unassigned': 'Retirou a ligação do repositório a uma pessoa',
  'code-repository.collection-requested': 'Pediu uma verificação do repositório de código',
  'code-repository.collection-scheduled': 'Agendou uma verificação do repositório de código',
  'code-repository.collection-failed': 'A verificação do repositório de código falhou',
  'code-repository.evidence-collected': 'Recolheu evidências do repositório de código',
  // External surface
  'external-surface.activated': 'Ativou a verificação do site e domínio',
  'external-surface.deactivated': 'Desativou a verificação do site e domínio',
  'external-surface.hosts-changed': 'Alterou os endereços a verificar',
  'external-surface.collection-requested': 'Pediu uma verificação do site e domínio',
  'external-surface.collection-scheduled': 'Agendou uma verificação do site e domínio',
  'external-surface.collection-failed': 'A verificação do site e domínio falhou',
  'external-surface.evidence-collected': 'Recolheu evidências do site e domínio',
  // AI Gateway (alinha#201, #277): what the AI drafted and the assistant's answers, never their text.
  'ai.draft.created': 'A IA preparou uma proposta para a consultora rever',
  'ai.assistant-answered': 'Fez uma pergunta ao assistente',
  // No provenance: the answer never reached the person (ADR 0011).
  'ai.assistant-rejected': 'O assistente não deu uma resposta válida',
  'ai.draft.requested': 'Pediu uma proposta à IA',
  'ai.draft.failed': 'A IA não conseguiu preparar a proposta',
}

/** Entity types, for the "Sobre" column and the filter. */
export const ENTITY_TYPES: Record<string, string> = {
  organization: 'Dados da organização',
  tenant: 'Conta da organização',
  invitation: 'Convites',
  member: 'Equipa',
  task: 'Tarefas',
  applicability: 'Âmbito regulatório',
  'cncs-qualification': 'Qualificação do CNCS',
  assessment: 'Avaliação',
  asset: 'Ativos',
  critical_service: 'Serviços críticos',
  risk: 'Riscos',
  email: 'Emails',
  provider_credential: 'Credenciais de fornecedor',
  code_repository_connection: 'Ligação ao repositório de código',
  code_repository_assignment: 'Responsável pelo repositório de código',
  external_surface: 'Site e domínio',
  job: 'Tarefas automáticas',
  assistant: 'Assistente',
  'ai-request': 'Pedidos à IA',
  roadmap: 'Roadmap',
  notification: 'Avisos',
}

/** Provider ids in `details.provider` (plugin ids, `secret/tenants/<tenant>/providers/<id>`). */
const PROVIDERS: Record<string, string> = {
  'code-repository': 'repositório de código',
  'external-surface': 'superfície externa',
}

/** Job types in `details.type` of `job.*` entries (`contracts/jobs/`). */
const JOB_TYPES: Record<string, string> = {
  'evidence.collect': 'recolha de evidências',
}

/** Field names in `details.changed` of `organization.updated` (organization plugin). */
const FIELDS: Record<string, string> = {
  name: 'nome',
  cae: 'CAE',
  sector: 'setor',
  subsector: 'subsetor',
  services: 'serviços',
  employees: 'número de trabalhadores',
  turnover: 'volume de negócios',
  address: 'morada',
  contacts: 'contactos',
  permanentContact: 'ponto de contacto permanente',
}


export function actionLabel(action: string): string {
  return ACTIONS[action] ?? 'Outra alteração'
}

export function entityLabel(entityType: string): string {
  return ENTITY_TYPES[entityType] ?? 'Outro'
}

/**
 * The actor is a Keycloak `sub` (names are not stored in the audit trail). The platform is "Sistema"; the person
 * signed in is named from the session, so their own changes never wait for the names call; everyone else comes from
 * `nameOf` (`useUserNames`, alinha#204), which answers "Utilizador removido" or "Utilizador", never an id.
 */
export function actorLabel(actor: string, me: { id: string; name: string } | null, nameOf: (subject: string) => string): string {
  if (actor === SYSTEM_SUBJECT) return SYSTEM_NAME
  if (me && actor === me.id) return me.name
  return nameOf(actor)
}

/** A short sentence with what the entry's details say, or null when there is nothing to add. */
export function detailsText(event: Pick<AuditEventDto, 'action' | 'details'>): string | null {
  const { details } = event
  const changed = details.changed
  if (Array.isArray(changed) && changed.length > 0) {
    // A field this page does not know yet reads "outros dados", never its code.
    const names = [...new Set(changed.filter((f): f is string => typeof f === 'string').map((f) => FIELDS[f] ?? 'outros dados'))]
    if (names.length > 0) return `Mudou: ${joinPt(names)}.`
  }
  // Never the provider's id: one this page does not know yet reads "outro fornecedor" (#24).
  if (typeof details.provider === 'string') return `Fornecedor: ${PROVIDERS[details.provider] ?? 'outro fornecedor'}.`
  if (event.action.startsWith('job.') && typeof details.type === 'string') {
    return `Tarefa: ${JOB_TYPES[details.type] ?? 'outra tarefa'}.`
  }
  return null
}

/** "a", "a e b", "a, b e c". */
function joinPt(items: string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`
}
