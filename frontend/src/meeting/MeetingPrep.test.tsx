import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { PluginHostContext, type PluginHost } from '@alinha/plugin-sdk'
import { MeetingPrep } from './MeetingPrep'

afterEach(cleanup)

function renderPrep(can: PluginHost['can'] = () => true) {
  const api = vi.fn(async (path: string, init?: { method?: string }) => {
    if (path === '/assistant/conversations' && init?.method === 'POST') return { id: 'c1', messages: [] }
    if (path === '/assistant/conversations/c1/messages') {
      return { id: 'c1', messages: [{ role: 'assistant', text: 'Proponha **fechar as 3 ações** em atraso.', sources: [], organizationSources: [{ id: 'roadmap', label: 'Plano de ação' }], notAnswered: false, heldForReview: false, createdAt: '2026-12-14T10:00:00Z' }] }
    }
    return undefined
  })
  const host = { tenantId: 't', organization: { id: 't', slug: 'acme', name: 'Acme' }, organizations: [], user: { id: 'u', name: 'Marta', roles: ['consultant'] }, can, api: api as PluginHost['api'], reauthenticate: async () => {} } as PluginHost
  render(<MemoryRouter><PluginHostContext.Provider value={host}><MeetingPrep /></PluginHostContext.Provider></MemoryRouter>)
  return api
}

describe('MeetingPrep', () => {
  it('prepares the meeting only when the consultant asks, and says which data it used', async () => {
    const api = renderPrep()
    expect(api).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Preparar reunião com IA' }))

    await waitFor(() => expect(screen.getByText(/fechar as 3 ações/)).toBeTruthy())
    expect(screen.getByText('Dados da organização: Plano de ação')).toBeTruthy()
  })

  it('is not offered without permission to use the assistant', () => {
    renderPrep((resource) => resource !== 'conversation')

    expect(screen.queryByRole('button', { name: 'Preparar reunião com IA' })).toBeNull()
  })
})
