import { describe, expect, it } from 'vitest'
import { automaticItems } from './automatic'

const TODAY = '2026-12-11'
const evidence = (provider: string, over: object = {}) => ({
  provider, satisfied: 5, notSatisfied: 1, lastCollectedAt: '2026-12-11T06:00:00Z', ...over,
})
const history = (framework: string, date: string) => ({ framework, points: [{ date: '2026-12-01', coverage: 0.4, openGaps: null }, { date, coverage: 0.5, openGaps: null }] })

describe('automaticItems', () => {
  it('is empty without data, so the card hides the group', () => {
    expect(automaticItems({ today: TODAY, evidence: null, history: null })).toEqual([])
    expect(automaticItems({ today: TODAY, evidence: [], history: [] })).toEqual([])
  })

  it('says each integration was checked, with the last collection today or on its date', () => {
    const items = automaticItems({
      today: TODAY,
      evidence: [evidence('external-surface'), evidence('code-repository', { lastCollectedAt: '2026-12-08T10:00:00Z', notSatisfied: 0, satisfied: 1 })],
      history: null,
    })
    expect(items).toEqual([
      { id: 'collected-external-surface', title: 'Verificámos o site e domínio', detail: '6 verificações: 5 passaram e 1 falhou. Última recolha hoje.' },
      { id: 'collected-code-repository', title: 'Verificámos o repositório de código', detail: '1 verificação: 1 passou e 0 falharam. Última recolha a 08/12/2026.' },
    ])
  })

  it('says the score was saved, for each framework, when its last point was', () => {
    const items = automaticItems({ today: TODAY, evidence: null, history: [history('nis2-qnrcs', '2026-12-11'), history('soc-cmm', '2026-12-09')] })
    expect(items.map((i) => [i.id, i.title, i.detail])).toEqual([
      ['score-nis2-qnrcs', 'Guardámos a cobertura de NIS2 (QNRCS)', 'Estado atualizado hoje: 50%.'],
      ['score-soc-cmm', 'Guardámos a cobertura de Maturidade do SOC (SOC-CMM)', 'Estado atualizado a 09/12/2026: 50%.'],
    ])
  })

  it('skips a framework with no points and an integration never collected', () => {
    expect(automaticItems({
      today: TODAY, evidence: [evidence('x', { lastCollectedAt: null })], history: [{ framework: 'nis2-qnrcs', points: [] }],
    })).toEqual([])
  })
})
