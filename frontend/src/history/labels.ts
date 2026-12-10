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
  // Dashboard & Reports: the board/auditor PDF (dashboard-reports#5).
  'report.export': 'Exportou o relatório em PDF',
  // Roadmap (assessment plugin)
  'roadmap.generate': 'Preparou o roadmap a partir da avaliação',
  'roadmap.action.propose': 'Propôs uma nova ação para o roadmap',
  // The AI's suggested order (assessment#66): the consultant asks for it and decides each item.
  'roadmap.ai_suggestion.create': 'Pediu à IA uma ordem para as ações do roadmap',
  'roadmap.ai_suggestion.accepted': 'Aceitou uma sugestão da IA para o roadmap',
  'roadmap.ai_suggestion.rejected': 'Rejeitou uma sugestão da IA para o roadmap',
  'roadmap.ai_suggestion.discard': 'Pôs de lado as sugestões da IA para pedir outras',
  // Assets, critical services and risks
  'asset.created': 'Juntou um ativo',
  'asset.updated': 'Alterou um ativo',
  'asset.deleted': 'Apagou um ativo',
  'critical_service.created': 'Juntou um serviço crítico',
  'critical_service.updated': 'Alterou um serviço crítico',
  'critical_service.deleted': 'Apagou um serviço crítico',
  'risk.registered': 'Registou um risco',
  'risk.updated': 'Alterou um risco',
  'risk.status-changed': 'Mudou o estado de um risco',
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
  // The assistant's conversations (alinha#353): what happened, never what was asked or answered.
  'assistant.conversation-created': 'Começou uma conversa com o assistente',
  'assistant.conversation-renamed': 'Mudou o nome de uma conversa com o assistente',
  'assistant.conversation-deleted': 'Apagou uma conversa com o assistente',
  'assistant.message-sent': 'Fez uma pergunta ao assistente',
  'assistant.message-answered': 'O assistente respondeu',
  'assistant.conversation-reviewed': 'Reviu uma resposta do assistente',
  'assistant.conversations-expired': 'Foram apagadas conversas antigas com o assistente',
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
  conversation: 'Conversas com o assistente',
  ai_suggestion: 'Sugestões da IA',
  ai_suggestion_item: 'Decisões sobre sugestões da IA',
}

/**
 * Not an entity type: a risk entry that linked or unlinked roadmap actions (the risk drawer's history,
 * `RiskHistory.describe` in risk-assets). The filter asks the API for risk entries and keeps these.
 */
export const RISK_LINKS = 'risk-links'
export const RISK_LINKS_LABEL = 'Riscos ↔ roadmap'

/** Provider ids in `details.provider` (plugin ids, `secret/tenants/<tenant>/providers/<id>`). */
const PROVIDERS: Record<string, string> = {
  'code-repository': 'repositório de código',
  'external-surface': 'superfície externa',
}

/** Job types in `details.type` of `job.*` entries (`contracts/jobs/`). */
const JOB_TYPES: Record<string, string> = {
  'evidence.collect': 'recolha de evidências',
}

/**
 * Field names in `details.changed`: `organization.updated` (organization plugin), and `asset.updated`,
 * `critical_service.updated` and `risk.updated` (risk-assets).
 */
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
  // Assets and critical services
  type: 'tipo',
  description: 'descrição',
  owner: 'responsável',
  criticality: 'criticidade',
  serviceIds: 'serviços críticos',
  // Risks
  assetId: 'ativo',
  threat: 'ameaça',
  vulnerability: 'fragilidade',
  likelihood: 'probabilidade',
  impact: 'impacto',
  treatment: 'tratamento',
  ownerId: 'responsável',
  acceptanceJustification: 'justificação da aceitação',
  plainLanguage: 'frase para a empresa',
  actions: 'ações do roadmap',
  reviewMonths: 'próxima revisão',
  residual: 'risco residual',
}

/** Risk statuses in `details.from`/`details.to` (risk-assets#19), as the risk register names them. */
const RISK_STATUSES: Record<string, string> = {
  open: 'por tratar',
  in_treatment: 'em tratamento',
  treated: 'tratado',
  accepted: 'aceite',
  archived: 'arquivado',
}


export function actionLabel(action: string): string {
  return ACTIONS[action] ?? 'Outra alteração'
}

export function entityLabel(entityType: string): string {
  return ENTITY_TYPES[entityType] ?? 'Outro'
}

/** How many ids a details list holds; 0 for anything that is not a list. */
const count = (value: unknown): number => (Array.isArray(value) ? value.length : 0)

/** Roadmap actions a risk entry linked when it was registered, or linked and unlinked when it was changed. */
function riskLinks(event: Pick<AuditEventDto, 'action' | 'details'>) {
  const { action, details } = event
  return {
    linked: action === 'risk.registered' ? count(details.actionIds) : 0,
    added: action === 'risk.updated' ? count(details.actionsAdded) : 0,
    removed: action === 'risk.updated' ? count(details.actionsRemoved) : 0,
  }
}

/**
 * Whether a risk entry linked or unlinked roadmap actions ("Riscos ↔ roadmap"). Entries written before risk-assets
 * counted the links only list "actions" among the changed fields.
 */
export function isRiskLinkChange(event: Pick<AuditEventDto, 'action' | 'details' | 'entityType'>): boolean {
  if (event.entityType !== 'risk') return false
  const { linked, added, removed } = riskLinks(event)
  const changed = event.details.changed
  return linked + added + removed > 0 || (event.action === 'risk.updated' && Array.isArray(changed) && changed.includes('actions'))
}

/** What the entry is about, for the timeline: a risk's link changes get their own context. */
export function contextLabel(event: Pick<AuditEventDto, 'action' | 'details' | 'entityType'>): string {
  return isRiskLinkChange(event) ? RISK_LINKS_LABEL : entityLabel(event.entityType)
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

/**
 * A short sentence with what the entry's details say, or null when there is nothing to add. Field names and counts
 * only, never values or ids (docs/audit.md).
 */
export function detailsText(event: Pick<AuditEventDto, 'action' | 'details'>): string | null {
  const { details } = event
  const { linked, added, removed } = riskLinks(event)
  // The links get their own sentence when the entry counts them; older risk entries only say "actions".
  const sentences = [
    changedText(details.changed, added + removed > 0),
    linked > 0 ? `Ligado a ${actionCount(linked)} do roadmap.` : null,
    added > 0 ? `Ligou o risco a ${actionCount(added)} do roadmap.` : null,
    removed > 0 ? `Desligou ${actionCount(removed)} do roadmap.` : null,
    riskStatusText(event),
  ].filter((s): s is string => s !== null)
  if (sentences.length > 0) return sentences.join(' ')
  // Never the provider's id: one this page does not know yet reads "outro fornecedor" (#24).
  if (typeof details.provider === 'string') return `Fornecedor: ${PROVIDERS[details.provider] ?? 'outro fornecedor'}.`
  if (event.action.startsWith('job.') && typeof details.type === 'string') {
    return `Tarefa: ${JOB_TYPES[details.type] ?? 'outra tarefa'}.`
  }
  return null
}

/**
 * "O estado passou para …" when a risk entry moved its status: `risk.status-changed`, or a new treatment on
 * `risk.updated`. A status this page does not know yet is not named.
 */
function riskStatusText(event: Pick<AuditEventDto, 'action' | 'details'>): string | null {
  if (event.action !== 'risk.status-changed' && event.action !== 'risk.updated') return null
  const to = event.details.to
  if (typeof to !== 'string') return null
  const status = RISK_STATUSES[to]
  return status ? `O estado passou para ${status}.` : 'O estado mudou.'
}

/** "Mudou: …" for `details.changed`, or null. [linksNamed]: the roadmap links have their own sentence. */
function changedText(changed: unknown, linksNamed: boolean): string | null {
  if (!Array.isArray(changed)) return null
  const fields = changed.filter((f): f is string => typeof f === 'string' && !(linksNamed && f === 'actions'))
  // A field this page does not know yet reads "outros dados", never its code.
  const names = [...new Set(fields.map((f) => FIELDS[f] ?? 'outros dados'))]
  return names.length > 0 ? `Mudou: ${joinPt(names)}.` : null
}

/** "1 ação", "3 ações". */
function actionCount(n: number): string {
  return n === 1 ? '1 ação' : `${n} ações`
}

/** "a", "a e b", "a, b e c". */
function joinPt(items: string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`
}
