import { describe, expect, it } from 'vitest'
import { consultantSteps, type ConsultantFacts, type RiskFact } from './consultantSteps'
import type { HomeState } from './homeState'

const WAITING: HomeState = { kind: 'waiting', assessmentId: 'a1', status: 'evaluated', updatedAt: '2026-12-01T10:00:00Z' }
const VALIDATED: HomeState = { kind: 'validated', assessmentId: 'a1', updatedAt: '2026-12-02T10:00:00Z' }

const risk = (level: RiskFact['level'], actionIds: string[] = [], assetId: string | null = null): RiskFact => ({ level, actionIds, assetId })

const assets = (...ids: string[]) => ({ ids, complete: true })

const facts = (overrides: Partial<ConsultantFacts> = {}): ConsultantFacts => ({
  state: WAITING,
  criticalAssets: assets(),
  risks: { items: [], complete: true },
  ...overrides,
})

const step = (f: ConsultantFacts, id: string) => consultantSteps(f).find((s) => s.id === id)

describe('consultantSteps (dashboard-reports#21)', () => {
  it('lists the three steps in the prototype order once the client has submitted', () => {
    expect(consultantSteps(facts()).map((s) => s.id)).toEqual(['critical-assets', 'link-high-risks', 'validate'])
  })

  it('shows nothing before the client submits, nor without the assessment', () => {
    for (const state of [{ kind: 'scope' }, { kind: 'start' }, { kind: 'in-progress', assessmentId: 'a1', progress: { answered: 1, total: 9 } }, null] as const) {
      expect(consultantSteps(facts({ state }))).toEqual([])
    }
  })

  describe('linking the high risks to roadmap actions', () => {
    it('is open while a high risk has no linked action, and opens the register', () => {
      const s = step(facts({ risks: { items: [risk('high', ['x1']), risk('high')], complete: true } }), 'link-high-risks')
      expect(s).toMatchObject({ done: false, meta: '1 de 2 ligados', action: { label: 'Abrir riscos', to: 'risks' } })
      expect(s?.hint).toBe('As ações ligadas sobem de prioridade.')
    })

    it('is done when every high risk has an action; medium and low risks do not count', () => {
      const s = step(facts({ risks: { items: [risk('high', ['x1']), risk('medium'), risk('low')], complete: true } }), 'link-high-risks')
      expect(s).toMatchObject({ done: true, meta: '1 de 1 ligado' })
    })

    it('stays open with no high risk, without a figure', () => {
      const s = step(facts({ risks: { items: [risk('medium')], complete: true } }), 'link-high-risks')
      expect(s?.done).toBe(false)
      expect(s?.meta).toBeUndefined()
    })

    it('is never done from part of the register: an unread page may hold an unlinked high risk', () => {
      expect(step(facts({ risks: { items: [risk('high', ['x1'])], complete: false } }), 'link-high-risks')?.done).toBe(false)
    })

    it('is left out without the register (no risk:read, loading or failed), and so is the critical assets step', () => {
      expect(consultantSteps(facts({ risks: null })).map((s) => s.id)).toEqual(['validate'])
    })
  })

  describe('risks on the critical assets', () => {
    it('counts the critical assets with a risk and offers a risk on the first one without', () => {
      const s = step(facts({ criticalAssets: assets('srv', 'erp', 'nas'), risks: { items: [risk('high', [], 'erp')], complete: true } }), 'critical-assets')
      expect(s).toMatchObject({
        done: false,
        hint: '1 de 3 ativos de criticidade alta já têm riscos.',
        action: { label: 'Registar risco', to: 'risks?new=1&asset=srv' },
      })
    })

    it('is done when every critical asset has a risk', () => {
      const s = step(facts({ criticalAssets: assets('srv'), risks: { items: [risk('low', [], 'srv')], complete: true } }), 'critical-assets')
      expect(s).toMatchObject({ done: true, hint: 'O ativo de criticidade alta já tem riscos.' })
    })

    it('says so for a single critical asset without risks', () => {
      expect(step(facts({ criticalAssets: assets('srv') }), 'critical-assets')?.hint).toBe('O ativo de criticidade alta ainda não tem riscos.')
    })

    it('without critical assets, a register with risks is enough', () => {
      expect(step(facts(), 'critical-assets')).toMatchObject({ done: false, hint: 'Ainda não há ativos de criticidade alta no inventário.', action: { to: 'risks?new=1' } })
      expect(step(facts({ risks: { items: [risk('low')], complete: true } }), 'critical-assets')?.done).toBe(true)
    })

    it('is never done with part of the inventory: a critical asset on a page not read may have no risk', () => {
      const s = step(facts({ criticalAssets: { ids: ['srv'], complete: false }, risks: { items: [risk('low', [], 'srv')], complete: true } }), 'critical-assets')
      expect(s).toMatchObject({ done: false, hint: 'Há demasiados ativos ou riscos para contar aqui. Confirme na lista de riscos.' })
    })

    it('with part of the register, names no asset, since its risk may be on a page not read', () => {
      const s = step(facts({ criticalAssets: assets('srv', 'erp'), risks: { items: [risk('high', [], 'erp')], complete: false } }), 'critical-assets')
      expect(s).toMatchObject({
        done: false,
        hint: 'Há demasiados ativos ou riscos para contar aqui. Confirme na lista de riscos.',
        action: { to: 'risks?new=1' },
      })
    })

    it('is still done with part of the register when every critical asset has a risk in it', () => {
      const s = step(facts({ criticalAssets: assets('srv'), risks: { items: [risk('high', [], 'srv')], complete: false } }), 'critical-assets')
      expect(s).toMatchObject({ done: true, hint: 'O ativo de criticidade alta já tem riscos.' })
    })

    it('is left out without the assets (no asset:read, loading or failed)', () => {
      expect(consultantSteps(facts({ criticalAssets: null })).map((s) => s.id)).toEqual(['link-high-risks', 'validate'])
    })
  })

  it('a submitted assessment links to the review screen, and validation closes the step', () => {
    const open = step(facts(), 'validate')
    expect(open?.done).toBe(false)
    expect(open?.action).toEqual({ label: 'Rever', to: 'assessment/review' })
    const done = step(facts({ state: VALIDATED }), 'validate')
    expect(done?.done).toBe(true)
    expect(done?.action).toBeUndefined()
  })
})
