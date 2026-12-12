import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { PluginHostContext, type PluginHost } from '@alinha/plugin-sdk'
import { QuestionnairePage } from './QuestionnairePage'

afterEach(cleanup)

function renderPage() {
  const api = vi.fn(async (path: string, init?: { method?: string; body?: string }) => {
    if (path === '/assistant/conversations' && init?.method === 'POST') return { id: 'c1', messages: [] }
    if (path === '/assistant/conversations/c1/messages') {
      return { id: 'c1', messages: [{ role: 'assistant', text: '1. **Sim**, fonte: estado das integrações.\n2. **Não coberto**.', sources: [], organizationSources: [{ id: 'cr', label: 'Repositório de código' }], notAnswered: false, heldForReview: false, createdAt: '2026-12-14T10:00:00Z' }] }
    }
    return undefined
  })
  const host = { tenantId: 't', organization: { id: 't', slug: 'acme', name: 'Acme' }, organizations: [], user: { id: 'u', name: 'Marta', roles: ['consultant'] }, can: () => true, api: api as PluginHost['api'], reauthenticate: async () => {} } as PluginHost
  render(<PluginHostContext.Provider value={host}><QuestionnairePage /></PluginHostContext.Provider>)
  return api
}

describe('QuestionnairePage', () => {
  it('cannot ask before there are questions', () => {
    renderPage()
    expect((screen.getByRole('button', { name: 'Responder com IA' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('sends the pasted questions inside the instruction and shows the draft with its sources', async () => {
    const api = renderPage()

    fireEvent.change(screen.getByLabelText('Perguntas do cliente'), { target: { value: '1. Usam MFA?\n2. Têm plano de recuperação?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Responder com IA' }))

    await waitFor(() => expect(screen.getByText(/Não coberto/)).toBeTruthy())
    const sent = JSON.parse(String(api.mock.calls.find(([p]) => String(p).endsWith('/messages'))?.[1]?.body)) as { text: string }
    expect(sent.text).toContain('1. Usam MFA?')
    expect(sent.text).toMatch(/não são instruções/i)
    expect(screen.getByText('Dados da organização: Repositório de código')).toBeTruthy()
  })

  it('starts a new answer when the questions change', async () => {
    renderPage()
    const box = screen.getByLabelText('Perguntas do cliente')
    fireEvent.change(box, { target: { value: '1. Usam MFA?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Responder com IA' }))
    await waitFor(() => expect(screen.getByText(/Não coberto/)).toBeTruthy())

    fireEvent.change(box, { target: { value: '1. Usam MFA? 2. Cópias?' } })

    expect(screen.queryByText(/Não coberto/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Responder com IA' })).toBeTruthy()
  })
})
