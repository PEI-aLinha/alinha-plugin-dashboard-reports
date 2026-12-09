import { describe, expect, it } from 'vitest'
import { historyQuery, invalidRange, isFiltered, NO_FILTERS, startOfDay } from './filters'
import { actionLabel, actorLabel, contextLabel, detailsText, entityLabel, isRiskLinkChange, RISK_LINKS, RISK_LINKS_LABEL } from './labels'

const me = { id: 'sub-marta', name: 'Marta Ferreira' }

describe('historyQuery', () => {
  it('sends only the page size when nothing is filtered', () => {
    expect(historyQuery(NO_FILTERS, 0, me.id)).toBe('pageSize=20')
  })

  it('sends the entity type, the page and "system" as given', () => {
    const q = new URLSearchParams(historyQuery({ ...NO_FILTERS, entityType: 'organization', actor: 'system' }, 2, me.id))
    expect(q.get('entityType')).toBe('organization')
    expect(q.get('actor')).toBe('system')
    expect(q.get('page')).toBe('2')
  })

  it('turns "me" into the signed-in user id, and drops it without a user', () => {
    expect(new URLSearchParams(historyQuery({ ...NO_FILTERS, actor: 'me' }, 0, me.id)).get('actor')).toBe(me.id)
    expect(new URLSearchParams(historyQuery({ ...NO_FILTERS, actor: 'me' }, 0, null)).has('actor')).toBe(false)
  })

  it('covers whole Lisbon days: from midnight to the next midnight (to is exclusive)', () => {
    const q = new URLSearchParams(historyQuery({ ...NO_FILTERS, fromDay: '2026-11-02', toDay: '2026-11-02' }, 0, null))
    expect(q.get('from')).toBe('2026-11-02T00:00:00.000Z')
    expect(q.get('to')).toBe('2026-11-03T00:00:00.000Z')
  })

  it('asks for risk entries, a whole page of them, for "Riscos ↔ roadmap" (#20)', () => {
    const q = new URLSearchParams(historyQuery({ ...NO_FILTERS, entityType: RISK_LINKS }, 1, null))
    expect(q.get('entityType')).toBe('risk')
    expect(q.get('pageSize')).toBe('100')
    expect(q.get('page')).toBe('1')
    expect(new URLSearchParams(historyQuery({ ...NO_FILTERS, entityType: 'risk' }, 0, null)).get('pageSize')).toBe('20')
  })

  it('rolls the end of a month over to the next month', () => {
    const q = new URLSearchParams(historyQuery({ ...NO_FILTERS, toDay: '2026-11-30' }, 0, null))
    expect(q.get('to')).toBe('2026-12-01T00:00:00.000Z')
  })
})

describe('startOfDay (Europe/Lisbon, whatever the browser zone)', () => {
  it('is UTC midnight in winter and 23:00 UTC the day before in summer', () => {
    expect(startOfDay('2026-01-15')?.toISOString()).toBe('2026-01-15T00:00:00.000Z')
    expect(startOfDay('2026-07-15')?.toISOString()).toBe('2026-07-14T23:00:00.000Z')
  })

  it('handles the days the clocks change, which are 23 and 25 hours long', () => {
    // 29 March 2026: 01:00 UTC → summer time. 25 October 2026: 01:00 UTC → winter time.
    expect(startOfDay('2026-03-29')?.toISOString()).toBe('2026-03-29T00:00:00.000Z')
    expect(startOfDay('2026-03-29', 1)?.toISOString()).toBe('2026-03-29T23:00:00.000Z')
    expect(startOfDay('2026-10-25')?.toISOString()).toBe('2026-10-24T23:00:00.000Z')
    expect(startOfDay('2026-10-25', 1)?.toISOString()).toBe('2026-10-26T00:00:00.000Z')
  })

  it('rolls over the end of the year', () => {
    expect(startOfDay('2026-12-31', 1)?.toISOString()).toBe('2027-01-01T00:00:00.000Z')
  })

  it('is null for days that are empty or not real dates, so a typed value never crashes the page', () => {
    for (const bad of ['', '2026-11', '0002-11-01', '275761-01-01', '2026-13-01', '2026-02-29', '2026-11-31', 'abcd-ef-gh']) {
      expect(startOfDay(bad), bad).toBeNull()
    }
    expect(startOfDay('2028-02-29')?.toISOString()).toBe('2028-02-29T00:00:00.000Z')
  })

  it('leaves out a day that does not parse instead of sending it', () => {
    const q = new URLSearchParams(historyQuery({ ...NO_FILTERS, fromDay: '0002-11-01', toDay: '2026-11-02' }, 0, null))
    expect(q.has('from')).toBe(false)
    expect(q.get('to')).toBe('2026-11-03T00:00:00.000Z')
  })
})

describe('isFiltered', () => {
  it('is false only with no filter at all, whatever the order of the fields', () => {
    expect(isFiltered(NO_FILTERS)).toBe(false)
    expect(isFiltered({ toDay: '', fromDay: '', actor: 'all', entityType: 'all' })).toBe(false)
    expect(isFiltered({ ...NO_FILTERS, actor: 'system' })).toBe(true)
    expect(isFiltered({ ...NO_FILTERS, entityType: 'organization' })).toBe(true)
    expect(isFiltered({ ...NO_FILTERS, fromDay: '2026-11-01' })).toBe(true)
    expect(isFiltered({ ...NO_FILTERS, toDay: '2026-11-01' })).toBe(true)
  })
})

describe('invalidRange', () => {
  it('is true only when both days are set and "until" is before "from"', () => {
    expect(invalidRange({ ...NO_FILTERS, fromDay: '2026-11-10', toDay: '2026-11-09' })).toBe(true)
    expect(invalidRange({ ...NO_FILTERS, fromDay: '2026-11-10', toDay: '2026-11-10' })).toBe(false)
    expect(invalidRange({ ...NO_FILTERS, fromDay: '2026-11-10' })).toBe(false)
  })
})

describe('labels', () => {
  it('names known actions and entities, and never shows a raw code for unknown ones', () => {
    expect(actionLabel('organization.updated')).toBe('Alterou os dados da organização')
    expect(actionLabel('not.recorded-yet')).toBe('Outra alteração')
    expect(entityLabel('organization')).toBe('Dados da organização')
    expect(entityLabel('not_recorded_yet')).toBe('Outro')
  })

  it('names the platform, the signed-in person and other people by their name (#204)', () => {
    const nameOf = (subject: string) => (subject === 'sub-rui' ? 'Rui Costa' : 'Utilizador removido')
    expect(actorLabel('system', me, nameOf)).toBe('Sistema')
    expect(actorLabel('sub-marta', me, nameOf)).toBe('Marta Ferreira')
    expect(actorLabel('sub-rui', me, nameOf)).toBe('Rui Costa')
    expect(actorLabel('sub-rui', null, nameOf)).toBe('Rui Costa')
    expect(actorLabel('sub-gone', me, nameOf)).toBe('Utilizador removido')
  })

  it('lists the changed fields in Portuguese, never the code of an unknown field', () => {
    expect(detailsText({ action: 'organization.updated', details: { changed: ['name'] } })).toBe('Mudou: nome.')
    expect(detailsText({ action: 'organization.updated', details: { changed: ['name', 'address', 'turnover'] } })).toBe(
      'Mudou: nome, morada e volume de negócios.',
    )
    expect(detailsText({ action: 'x.y', details: { changed: ['newField', 3] } })).toBe('Mudou: outros dados.')
    expect(detailsText({ action: 'x.y', details: { changed: ['name', 'newField', 'otherField'] } })).toBe('Mudou: nome e outros dados.')
  })

  it('names background jobs and their type, and lets them be filtered', () => {
    expect(actionLabel('job.completed')).toBe('Concluiu uma tarefa automática')
    expect(actionLabel('job.failed')).toBe('Uma tarefa automática falhou')
    expect(entityLabel('job')).toBe('Tarefas automáticas')
    expect(detailsText({ action: 'job.completed', details: { type: 'evidence.collect', version: 1, attempt: 1 } })).toBe(
      'Tarefa: recolha de evidências.',
    )
    expect(detailsText({ action: 'job.dispatched', details: { type: 'report.render' } })).toBe('Tarefa: outra tarefa.')
  })

  it('shows the provider for credentials, and nothing when there are no details', () => {
    expect(detailsText({ action: 'tenant_secret.put', details: { provider: 'code-repository' } })).toBe(
      'Fornecedor: repositório de código.',
    )
    expect(detailsText({ action: 'tenant_secret.put', details: { provider: 'external-surface' } })).toBe(
      'Fornecedor: superfície externa.',
    )
    // A provider this page does not know yet is never shown by its id (#24).
    expect(detailsText({ action: 'tenant_secret.put', details: { provider: 'acme-siem' } })).toBe('Fornecedor: outro fornecedor.')
    expect(detailsText({ action: 'tenant.provisioned', details: {} })).toBeNull()
    expect(detailsText({ action: 'organization.updated', details: { changed: [] } })).toBeNull()
  })
})

describe('risks, assets and their roadmap links (#20)', () => {
  const ACTION_A = '3f1c9a2e-7b4d-4e8a-9c1f-2a6b8d0e4f13'
  const ACTION_B = '8d2e4f6a-1b3c-4d5e-8f7a-9b0c1d2e3f4a'

  it('names the fields of risks, assets and critical services, never their values', () => {
    expect(detailsText({ action: 'risk.updated', details: { changed: ['likelihood', 'impact'], levelBefore: 'medium', level: 'high' } })).toBe(
      'Mudou: probabilidade e impacto.',
    )
    expect(detailsText({ action: 'asset.updated', details: { changed: ['criticality', 'serviceIds'] } })).toBe(
      'Mudou: criticidade e serviços críticos.',
    )
    expect(detailsText({ action: 'critical_service.updated', details: { changed: ['owner', 'description'] } })).toBe(
      'Mudou: responsável e descrição.',
    )
    // The risk's owner and the asset's owner are both "responsável": said once.
    expect(detailsText({ action: 'risk.updated', details: { changed: ['ownerId', 'owner'] } })).toBe('Mudou: responsável.')
  })

  it('counts the roadmap actions a risk linked and unlinked, and never shows their ids', () => {
    const text = detailsText({
      action: 'risk.updated',
      details: { changed: ['actions', 'treatment'], actionsAdded: [ACTION_A, ACTION_B], actionsRemoved: [ACTION_B] },
    })
    expect(text).toBe('Mudou: tratamento. Ligou o risco a 2 ações do roadmap. Desligou 1 ação do roadmap.')
    expect(detailsText({ action: 'risk.updated', details: { changed: ['actions'], actionsAdded: [], actionsRemoved: [ACTION_A] } })).toBe(
      'Desligou 1 ação do roadmap.',
    )
    expect(detailsText({ action: 'risk.registered', details: { assetId: ACTION_A, level: 'high', actionIds: [ACTION_A, ACTION_B] } })).toBe(
      'Ligado a 2 ações do roadmap.',
    )
    expect(detailsText({ action: 'risk.registered', details: { assetId: null, level: 'low', actionIds: [] } })).toBeNull()
    expect(text).not.toContain(ACTION_A)
  })

  it('says the status a risk moved to, by a status change or by a new treatment (risk-assets#19)', () => {
    expect(actionLabel('risk.status-changed')).toBe('Mudou o estado de um risco')
    expect(detailsText({ action: 'risk.status-changed', details: { from: 'in_treatment', to: 'treated' } })).toBe(
      'O estado passou para tratado.',
    )
    expect(detailsText({ action: 'risk.updated', details: { changed: ['treatment'], from: 'treated', to: 'accepted' } })).toBe(
      'Mudou: tratamento. O estado passou para aceite.',
    )
    expect(detailsText({ action: 'risk.updated', details: { changed: ['reviewMonths', 'residual', 'description'] } })).toBe(
      'Mudou: próxima revisão, risco residual e descrição.',
    )
    // A status this page does not know yet is not shown as its code.
    expect(detailsText({ action: 'risk.status-changed', details: { from: 'open', to: 'someday' } })).toBe('O estado mudou.')
    // Only risk entries: `to` means nothing elsewhere.
    expect(detailsText({ action: 'asset.updated', details: { to: 'treated' } })).toBeNull()
  })

  it('reads an older risk entry, which only says "actions" changed, as a change to its roadmap actions', () => {
    expect(detailsText({ action: 'risk.updated', details: { changed: ['actions'] } })).toBe('Mudou: ações do roadmap.')
  })

  it('puts the risk entries that changed links under "Riscos ↔ roadmap", and nothing else', () => {
    const risk = (action: string, details: Record<string, unknown>) => ({ action, entityType: 'risk', details })
    const linkChanges = [
      risk('risk.updated', { changed: ['actions'], actionsAdded: [ACTION_A], actionsRemoved: [] }),
      risk('risk.updated', { changed: ['actions'], actionsAdded: [], actionsRemoved: [ACTION_A] }),
      risk('risk.updated', { changed: ['actions'] }),
      risk('risk.registered', { level: 'high', actionIds: [ACTION_A] }),
    ]
    const others = [
      risk('risk.updated', { changed: ['impact'], levelBefore: 'low', level: 'medium' }),
      risk('risk.updated', { changed: ['assetId'], cause: 'asset.deleted' }),
      risk('risk.registered', { level: 'low', actionIds: [] }),
      // Not a risk: never a link change, whatever its details say.
      { action: 'asset.updated', entityType: 'asset', details: { changed: ['actions'], actionsAdded: [ACTION_A] } },
    ]
    for (const e of linkChanges) {
      expect(isRiskLinkChange(e), JSON.stringify(e)).toBe(true)
      expect(contextLabel(e)).toBe(RISK_LINKS_LABEL)
    }
    for (const e of others) expect(isRiskLinkChange(e), JSON.stringify(e)).toBe(false)
    expect(contextLabel(others[0])).toBe('Riscos')
    expect(contextLabel(others[3])).toBe('Ativos')
  })
})

/**
 * Every action and entity type the core and the MVP plugins record today (`AuditTrail.record(` on each repo's main).
 * When a plugin records a new one, add it here and its label in labels.ts (#24).
 */
const RECORDED_ACTIONS = [
  // core
  'tenant.provisioned', 'tenant.consultant_assigned', 'tenant.invitation-created', 'tenant.invitation-revoked',
  'tenant.invitation-accepted', 'tenant.member-removed', 'tenant_secret.put', 'tenant_secret.delete',
  // core, once alinha#269 and #201/#277 merge
  'tenant.invitation-refused', 'ai.draft.created', 'ai.assistant-answered',
  'job.dispatched', 'job.completed', 'job.retried', 'job.failed', 'job.dead', 'job.timed_out',
  'ai.assistant-rejected', 'ai.draft.requested', 'ai.draft.failed',
  // organization
  'organization.registered', 'organization.updated', 'organization.scope-answered',
  'organization.nis2-classification-changed', 'organization.qualification-registered',
  'organization.qualification-corrected', 'organization.task-assigned', 'organization.task-unassigned',
  'organization.task-completed', 'organization.task-cancelled', 'organization.task-due-date-changed',
  'organization.task-reminded',
  // assessment
  'assessment.started', 'assessment.answer.saved', 'assessment.submitted', 'assessment.evaluated',
  'assessment.validate', 'roadmap.generate', 'roadmap.action.propose',
  // risk-assets
  'asset.created', 'asset.updated', 'asset.deleted', 'critical_service.created', 'critical_service.updated',
  'critical_service.deleted', 'risk.registered', 'risk.updated',
  // risk-assets, once risk-assets#45 merges
  'risk.status-changed',
  // assessment: the AI suggestions for the roadmap (assessment#66)
  'roadmap.ai_suggestion.create', 'roadmap.ai_suggestion.accepted', 'roadmap.ai_suggestion.rejected',
  'roadmap.ai_suggestion.discard',
  // core: the assistant's conversations (alinha#353)
  'assistant.conversation-created', 'assistant.conversation-renamed', 'assistant.conversation-deleted',
  'assistant.message-sent', 'assistant.message-answered', 'assistant.conversation-reviewed',
  'assistant.conversations-expired',
  // notifications
  'email.queue', 'notification.create', 'notification.read', 'notification.read-all',
  // code-repository
  'code-repository.app-install-started', 'code-repository.app-install-refused', 'code-repository.connected',
  'code-repository.reconfigured', 'code-repository.disconnected', 'code-repository.assigned',
  'code-repository.unassigned', 'code-repository.collection-requested', 'code-repository.collection-scheduled',
  'code-repository.collection-failed', 'code-repository.evidence-collected',
  // external-surface
  'external-surface.activated', 'external-surface.deactivated', 'external-surface.hosts-changed',
  'external-surface.collection-requested', 'external-surface.collection-scheduled',
  'external-surface.collection-failed', 'external-surface.evidence-collected',
]

const RECORDED_ENTITIES = [
  'tenant', 'invitation', 'member', 'provider_credential', 'job', 'organization', 'applicability',
  'cncs-qualification', 'task', 'assessment', 'asset', 'critical_service', 'risk', 'email',
  'code_repository_connection', 'code_repository_assignment', 'external_surface', 'assistant', 'ai-request',
  'roadmap', 'notification', 'conversation',
  // assessment: the AI suggestions for the roadmap (assessment#66)
  'ai_suggestion', 'ai_suggestion_item',
]

describe('every recorded action and entity has a label (#24)', () => {
  it.each(RECORDED_ACTIONS)('%s', (action) => {
    expect(actionLabel(action)).not.toBe('Outra alteração')
  })

  it.each(RECORDED_ENTITIES)('entity %s', (entity) => {
    expect(entityLabel(entity)).not.toBe('Outro')
  })

  it('names the assessment steps in plain words', () => {
    expect(actionLabel('assessment.submitted')).toBe('Submeteu a avaliação')
  })

  it('names the AI suggestions for the roadmap and the assistant conversations', () => {
    expect(actionLabel('roadmap.ai_suggestion.accepted')).toBe('Aceitou uma sugestão da IA para o roadmap')
    expect(actionLabel('assistant.message-sent')).toBe('Fez uma pergunta ao assistente')
    expect(entityLabel('conversation')).toBe('Conversas com o assistente')
    expect(entityLabel('ai_suggestion_item')).toBe('Decisões sobre sugestões da IA')
  })

  it('names the roadmap and the assessment validation', () => {
    expect(actionLabel('roadmap.generate')).toBe('Preparou o roadmap a partir da avaliação')
    expect(actionLabel('roadmap.action.propose')).toBe('Propôs uma nova ação para o roadmap')
    expect(actionLabel('assessment.validate')).toBe('Validou os resultados e o roadmap')
    expect(entityLabel('roadmap')).toBe('Roadmap')
    expect(actionLabel('roadmap.not-recorded-yet')).toBe('Outra alteração')
  })
})

it('the entity filter never shows two options with the same text', () => {
  const labels = [...RECORDED_ENTITIES.map(entityLabel), RISK_LINKS_LABEL]
  expect(new Set(labels).size).toBe(labels.length)
})
