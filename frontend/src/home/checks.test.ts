import { describe, expect, it } from 'vitest'
import { failedRepositoryChecks, failedSurfaceChecks } from './checks'

const surface = (check: 'spf' | 'dmarc' | 'caa', outcome: 'PASS' | 'FAIL' | 'UNKNOWN', host = 'acme.pt') => ({
  check, outcome, host, informational: check === 'caa',
})

describe('failed checks', () => {
  it('counts only real failures: no recommendation and nothing that could not be checked', () => {
    const evidence = [surface('spf', 'FAIL'), surface('dmarc', 'UNKNOWN'), surface('caa', 'FAIL'), surface('dmarc', 'PASS')]
    expect(failedSurfaceChecks(evidence)).toEqual({ source: 'external-surface', labels: ['Servidores autorizados a enviar email (SPF)'], count: 1 })
  })

  it('names a check once even when it fails on several hosts or repositories', () => {
    expect(failedSurfaceChecks([surface('spf', 'FAIL'), surface('spf', 'FAIL', 'www.acme.pt')])).toMatchObject({ count: 2, labels: { length: 1 } })
    expect(failedRepositoryChecks([{ check: 'secret_scanning', outcome: 'FAIL' }, { check: 'secret_scanning', outcome: 'FAIL' }]))
      .toEqual({ source: 'code-repository', labels: ['Deteção de segredos no código'], count: 2 })
  })

  it('is null without failures', () => {
    expect(failedSurfaceChecks([surface('spf', 'PASS')])).toBeNull()
    expect(failedRepositoryChecks([])).toBeNull()
  })
})
