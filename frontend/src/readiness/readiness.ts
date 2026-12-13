import type { ApiResponse } from '@alinha/api-client'

export type AuditReadiness = ApiResponse<'/api/dashboard-reports/audit-readiness'>
export type ReadinessFramework = AuditReadiness['frameworks'][number]
export type ReadinessStatus = ReadinessFramework['status']
export type ReadinessStep = AuditReadiness['steps'][number]

export const READINESS_PATH = '/dashboard-reports/audit-readiness'

/** Asked of the assistant on this page; its tool `get_audit_readiness` gives it the numbers. */
export const READINESS_QUESTION =
  'Resume em poucas frases o estado de prontidão desta organização para uma auditoria e diz por onde começar, ' +
  'primeiro o que a plataforma já verifica sozinha e depois o que a equipa ainda tem de fazer.'

export const STATUS_LABEL: Record<ReadinessStatus, string> = {
  READY: 'Pronto para a avaliação',
  CLOSE: 'Perto de estar pronto',
  IN_PROGRESS: 'Ainda em preparação',
  UNKNOWN: 'Estado ainda desconhecido',
}

export const STATUS_TONE: Record<ReadinessStatus, 'signal' | 'dark' | 'outline'> = {
  READY: 'signal',
  CLOSE: 'dark',
  IN_PROGRESS: 'outline',
  UNKNOWN: 'outline',
}

const plural = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`)

/** What the person does next, in plain words, from a step the backend ordered. */
export function stepText(step: ReadinessStep): string {
  switch (step.kind) {
    case 'VALIDATE_ASSESSMENT': return 'Concluir e validar a avaliação com a equipa de consultoria.'
    case 'FIX_FAILING_CHECKS': return `Corrigir ${plural(step.count, 'verificação automática que falha', 'verificações automáticas que falham')}.`
    case 'CLOSE_OVERDUE_ACTIONS': return `Fechar ${plural(step.count, 'ação em atraso', 'ações em atraso')} do plano.`
    case 'CLOSE_GAPS': return step.count === 1 ? 'Fechar 1 lacuna que ainda falta.' : `Fechar ${step.count} lacunas que ainda faltam.`
  }
}

export const percent = (coverage: number | null) => (coverage === null ? '—' : `${Math.round(coverage * 100)}%`)
