import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { PluginHostContext, type PluginHost } from '@alinha/plugin-sdk'
import type { ScoreHistoryDto } from '@alinha/api-client'
import { ScoreTrendCard } from './ScoreTrendCard'

afterEach(cleanup)

function renderCard(answer: ScoreHistoryDto) {
  const host = { tenantId: 't1', can: () => true, api: vi.fn(async () => answer) } as unknown as PluginHost
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PluginHostContext.Provider value={host}><ScoreTrendCard /></PluginHostContext.Provider>
    </QueryClientProvider>,
  )
}

describe('ScoreTrendCard', () => {
  it('says there is no history yet, honestly', async () => {
    renderCard({ items: [] })
    expect(await screen.findByText(/Ainda não há histórico/)).toBeTruthy()
  })

  it('shows the delta sentence and a sparkline when there is history', async () => {
    renderCard({
      items: [{
        framework: 'nis2-qnrcs',
        points: [{ date: '2026-11-01', coverage: 0.4, openGaps: 3 }, { date: '2026-12-01', coverage: 0.46, openGaps: 2 }],
        trend: { deltaPoints: 6, days: 30 },
      }],
    })
    expect(await screen.findByText('subiu 6 pontos em 30 dias.')).toBeTruthy()
    expect(screen.getByRole('img', { name: /Evolução da cobertura de NIS2/ })).toBeTruthy()
  })

  it('does not claim a trend with too little history', async () => {
    renderCard({ items: [{ framework: 'nis2-qnrcs', points: [{ date: '2026-12-10', coverage: 0.5, openGaps: 1 }], trend: null }] })
    expect(await screen.findByText(/ainda não há histórico suficiente/)).toBeTruthy()
  })
})
