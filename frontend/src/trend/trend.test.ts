import { describe, expect, it } from 'vitest'
import { sparkline, trendSentence, trendText, type FrameworkHistory } from './trend'

const history = (over: Partial<FrameworkHistory> = {}): FrameworkHistory => ({
  framework: 'nis2-qnrcs',
  points: [{ date: '2026-11-01', coverage: 0.4, openGaps: 3 }, { date: '2026-12-01', coverage: 0.46, openGaps: 2 }],
  trend: { deltaPoints: 6, days: 30 },
  ...over,
})

describe('trendSentence', () => {
  it('says up, down and flat with the span', () => {
    expect(trendSentence({ deltaPoints: 6, days: 30 })).toBe('subiu 6 pontos em 30 dias')
    expect(trendSentence({ deltaPoints: -1, days: 14 })).toBe('desceu 1 ponto em 14 dias')
    expect(trendSentence({ deltaPoints: 0, days: 9 })).toBe('manteve-se em 9 dias')
  })
})

describe('trendText', () => {
  it('names the framework and the change', () => {
    expect(trendText(history())).toBe('NIS2 (QNRCS): subiu 6 pontos em 30 dias.')
  })
  it('says there is not enough history instead of inventing a change', () => {
    expect(trendText(history({ trend: null }))).toContain('ainda não há histórico suficiente')
  })
})

describe('sparkline', () => {
  it('has no line with fewer than two points', () => {
    expect(sparkline([], 100, 20)).toBeNull()
    expect(sparkline(history().points.slice(0, 1), 100, 20)).toBeNull()
  })
  it('puts the lowest value at the bottom and the highest at the top, oldest at the left', () => {
    const line = sparkline(history().points, 100, 20, 0)!
    expect(line.points).toBe('0.0,20.0 100.0,0.0')
    expect(line.last).toEqual({ x: 100, y: 0 })
  })
  it('does not divide by zero for a flat series', () => {
    const flat = [{ date: '2026-11-01', coverage: 0.5, openGaps: null }, { date: '2026-11-08', coverage: 0.5, openGaps: null }]
    expect(sparkline(flat, 100, 20, 0)!.points).toBe('0.0,20.0 100.0,20.0')
  })
})
