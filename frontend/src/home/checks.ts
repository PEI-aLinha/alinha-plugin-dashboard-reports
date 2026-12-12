/**
 * What failed in the automatic checks of the two providers, in plain words. The labels are the providers' own
 * (a plugin frontend cannot import another's); typed by the contract, so a new check fails the typecheck here.
 */
import type { components } from '@alinha/api-client'

type Schemas = components['schemas']
export type SurfaceEvidence = Schemas['ExternalSurfaceEvidence']
export type RepositoryEvidence = Schemas['CodeRepositoryEvidence']

export const SURFACE_LABEL: Record<SurfaceEvidence['check'], string> = {
  tls_version: 'Ligação cifrada atual',
  tls_legacy: 'Versões antigas de cifra desligadas',
  tls_certificate: 'Certificado do site válido',
  https_redirect: 'Visitantes enviados para a ligação segura',
  hsts: 'Navegador obrigado a usar a ligação segura',
  csp: 'Regras sobre o conteúdo que o site carrega',
  content_type_options: 'Ficheiros abertos só pelo tipo indicado',
  frame_protection: 'Site protegido contra ser embutido noutros',
  referrer_policy: 'Endereços visitados não são partilhados',
  security_txt: 'Contacto para comunicar falhas de segurança',
  spf: 'Servidores autorizados a enviar email (SPF)',
  dkim: 'Emails assinados digitalmente (DKIM)',
  dmarc: 'Política contra emails falsificados (DMARC)',
  mta_sts: 'Email recebido só por ligação cifrada (MTA-STS)',
  caa: 'Entidades autorizadas a emitir certificados',
  dnssec: 'Domínio assinado (DNSSEC)',
}

const REPOSITORY_LABEL: Record<RepositoryEvidence['check'], string> = {
  branch_protection: 'Ramo principal protegido',
  required_reviews: 'Revisão obrigatória das alterações',
  dependency_alerts: 'Alertas de dependências vulneráveis',
  secret_scanning: 'Deteção de segredos no código',
}

export interface FailedChecks {
  source: 'external-surface' | 'code-repository'
  /** Each failed check once. */
  labels: string[]
  /** Failures, counting each host or repository. */
  count: number
}

function failed(source: FailedChecks['source'], labels: string[]): FailedChecks | null {
  return labels.length > 0 ? { source, labels: [...new Set(labels)], count: labels.length } : null
}

/** A failure that counts: recommendations (`informational`) are not evidence for any control. */
export const isSurfaceFailure = (e: Pick<SurfaceEvidence, 'outcome' | 'informational'>) => e.outcome === 'FAIL' && !e.informational

export const failedSurfaceChecks = (evidence: readonly Pick<SurfaceEvidence, 'check' | 'outcome' | 'informational'>[]) =>
  failed('external-surface', evidence.filter(isSurfaceFailure).map((e) => SURFACE_LABEL[e.check]))

export const failedRepositoryChecks = (evidence: readonly Pick<RepositoryEvidence, 'check' | 'outcome'>[]) =>
  failed('code-repository', evidence.filter((e) => e.outcome === 'FAIL').map((e) => REPOSITORY_LABEL[e.check]))
