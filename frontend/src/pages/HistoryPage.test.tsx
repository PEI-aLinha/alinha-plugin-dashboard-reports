import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import type { AuditEventDto, AuditEventPageDto } from '@alinha/api-client'
import { ApiError, PluginHostContext, type PluginHost } from '@alinha/plugin-sdk'
import { HistoryPage } from './HistoryPage'

afterEach(() => {
  cleanup()
  // Undo any focus override, even when a test failed before resetting it.
  focusManager.setFocused(undefined)
})

const ME = { id: 'sub-marta', name: 'Marta Ferreira', roles: ['consultant'] }

function event(overrides: Partial<AuditEventDto>): AuditEventDto {
  return {
    id: crypto.randomUUID(),
    actor: 'system',
    action: 'tenant.provisioned',
    entityType: 'tenant',
    entityId: 't1',
    details: {},
    provenance: null,
    occurredAt: '2026-11-20T10:30:00Z',
    ...overrides,
  }
}

function pageOf(items: AuditEventDto[], total = items.length, page = 0): AuditEventPageDto {
  return { items, page, pageSize: 20, total }
}

const RUI = '7c9e6679-7425-40de-944b-e07fc1f90ae7'
const GONE = '9b2f4c1e-3d5a-4e8b-a1c7-2f6d8e0b4a93'

/** `POST /users/names` as the core answers it: people related to the organization by name, anyone else as removed. */
async function knownNames(init?: RequestInit): Promise<unknown> {
  const { subjects } = JSON.parse(String(init?.body)) as { subjects: string[] }
  const known: Record<string, string> = { [ME.id]: ME.name, [RUI]: 'Rui Costa' }
  return {
    names: Object.fromEntries(
      subjects.map((s) => [s, known[s] ? { name: known[s], kind: 'person' } : { name: 'Utilizador removido', kind: 'removed' }]),
    ),
  }
}

/** [api] answers the history; the names call goes to [names], so `spy` only sees history requests. */
function renderPage(
  api: (path: string, init?: RequestInit) => Promise<unknown>,
  user: PluginHost['user'] = ME,
  names: (init?: RequestInit) => Promise<unknown> = knownNames,
  can: PluginHost['can'] = () => true,
) {
  const spy = vi.fn(api)
  const host: PluginHost = {
    tenantId: 't1',
    organization: { id: 't1', slug: 'acme', name: 'Componentes Águeda, Lda.' },
    user,
    can,
    api: ((path: string, init?: RequestInit) => (path === '/users/names' ? names(init) : spy(path, init))) as PluginHost['api'],
    reauthenticate: async () => {},
  }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <PluginHostContext.Provider value={host}>
        <MemoryRouter><HistoryPage /></MemoryRouter>
      </PluginHostContext.Provider>
    </QueryClientProvider>,
  )
  return spy
}

/**
 * Radix Select keeps a hidden native <select> in sync inside a form; changing it is how a test picks an option
 * without the pointer events jsdom does not have. 0 is "Sobre", 1 is "Quem".
 */
function nativeSelect(index: number): HTMLSelectElement {
  const selects = document.querySelectorAll('form[role="search"] select')
  return selects[index] as HTMLSelectElement
}

/** The query of the last call to host.api. */
function lastQuery(spy: ReturnType<typeof vi.fn>): URLSearchParams {
  const path = spy.mock.calls.at(-1)?.[0] as string
  expect(path.startsWith('/audit/events?')).toBe(true)
  return new URLSearchParams(path.split('?')[1])
}

describe('HistoryPage', () => {
  it('shows who changed what, in plain Portuguese', async () => {
    renderPage(async () =>
      pageOf([
        event({ actor: 'sub-marta', action: 'organization.updated', entityType: 'organization', details: { changed: ['name', 'address'] } }),
        event({ actor: RUI, action: 'organization.registered', entityType: 'organization' }),
      ]),
    )

    expect(await screen.findAllByText('Alterou os dados da organização')).not.toHaveLength(0)
    expect(screen.getAllByText('Mudou: nome e morada.')).not.toHaveLength(0)
    expect(screen.getAllByText('Marta Ferreira')).not.toHaveLength(0)
    expect((await screen.findAllByText('Rui Costa')).length).toBeGreaterThan(0)
    expect(screen.getByRole('heading', { level: 1, name: 'Histórico de alterações' })).toBeTruthy()
  })

  it('names other people, the platform and removed accounts, and never shows an id (#204)', async () => {
    renderPage(async () => pageOf([event({ actor: RUI }), event({ actor: 'system' }), event({ actor: GONE })]))

    expect((await screen.findAllByText('Rui Costa')).length).toBeGreaterThan(0)
    expect(screen.getAllByText('Sistema').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Utilizador removido').length).toBeGreaterThan(0)
    expect(document.body.textContent).not.toContain(RUI)
    expect(document.body.textContent).not.toContain(GONE)
  })

  it('still shows the history when the names cannot be loaded', async () => {
    renderPage(
      async () => pageOf([event({ actor: RUI, action: 'organization.updated', entityType: 'organization' })]),
      ME,
      async () => {
        throw new ApiError(503, '/users/names')
      },
    )

    expect(await screen.findAllByText('Alterou os dados da organização')).not.toHaveLength(0)
    await waitFor(() => expect(screen.getAllByText('Utilizador').length).toBeGreaterThan(0))
    expect(document.body.textContent).not.toContain(RUI)
    expect(screen.queryByText('Não conseguimos carregar estes dados')).toBeNull()
  })

  it('says when there is nothing recorded yet', async () => {
    renderPage(async () => pageOf([]))
    expect(await screen.findByText('Ainda não há alterações registadas')).toBeTruthy()
  })

  it('sends the chosen days and offers to clear the filters when nothing matches', async () => {
    const spy = renderPage(async () => pageOf([]))
    await screen.findByText('Ainda não há alterações registadas')

    fireEvent.change(screen.getByRole('textbox', { name: /Desde/ }), { target: { value: '01112026' } })

    expect((screen.getByRole('textbox', { name: /Desde/ }) as HTMLInputElement).value).toBe('01/11/2026')
    await waitFor(() => expect(lastQuery(spy).get('from')).toBe('2026-11-01T00:00:00.000Z'))
    fireEvent.click(await screen.findByRole('button', { name: 'Limpar os filtros' }))
    await waitFor(() => expect(lastQuery(spy).has('from')).toBe(false))
  })

  it('does not ask the server when "until" is before "from", and says why', async () => {
    const spy = renderPage(async () => pageOf([]))
    await screen.findByText('Ainda não há alterações registadas')
    fireEvent.change(screen.getByRole('textbox', { name: /Desde/ }), { target: { value: '10/11/2026' } })
    await waitFor(() => expect(lastQuery(spy).has('from')).toBe(true))
    const calls = spy.mock.calls.length

    fireEvent.change(screen.getByRole('textbox', { name: /Até/ }), { target: { value: '09/11/2026' } })

    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByText('Esta data é anterior à data "Desde".')).toBeTruthy()
    expect(spy.mock.calls.length).toBe(calls)
  })

  it('filters to the signed-in person by their id', async () => {
    const spy = renderPage(async () => pageOf([]))
    await screen.findByText('Ainda não há alterações registadas')

    fireEvent.change(nativeSelect(1), { target: { value: 'me' } })

    await waitFor(() => expect(lastQuery(spy).get('actor')).toBe(ME.id))
  })

  it('does not offer "only mine" when nobody is signed in', async () => {
    renderPage(async () => pageOf([]), null)
    await screen.findByText('Ainda não há alterações registadas')
    const values = [...nativeSelect(1).options].map((o) => o.value)
    expect(values).not.toContain('me')
    expect(values).toContain('system')
  })

  it('goes back to the last page when the history gets shorter', async () => {
    let total = 45
    const spy = renderPage(async (path) => {
      const page = Number(new URLSearchParams(path.split('?')[1]).get('page') ?? 0)
      return pageOf(page * 20 < total ? [event({ id: `e${page}` })] : [], total, page)
    })
    await screen.findByText(/Página 1 de 3/)
    fireEvent.click(screen.getByRole('button', { name: 'Seguinte' }))
    await screen.findByText(/Página 2 de 3/)
    fireEvent.click(screen.getByRole('button', { name: 'Seguinte' }))
    await screen.findByText(/Página 3 de 3/)

    // Someone's entries drop out of the filter; the open page is refetched when the window gets focus again.
    total = 30
    focusManager.setFocused(false)
    focusManager.setFocused(true)

    expect(await screen.findByText(/Página 2 de 2/)).toBeTruthy()
    expect(lastQuery(spy).get('page')).toBe('1')
  })

  it('marks the table as loading while the next page arrives', async () => {
    let release: () => void = () => {}
    renderPage(async (path) => {
      const page = Number(new URLSearchParams(path.split('?')[1]).get('page') ?? 0)
      if (page > 0) await new Promise<void>((r) => { release = r })
      return pageOf([event({ id: `e${page}` })], 45, page)
    })
    await screen.findByText(/Página 1 de 3/)
    expect(document.querySelector('[aria-busy="true"]')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Seguinte' }))

    await waitFor(() => expect(document.querySelector('[aria-busy="true"]')).not.toBeNull())
    release()
    await waitFor(() => expect(document.querySelector('[aria-busy="true"]')).toBeNull())
  })

  it('does not keep the old rows on screen while a new filter loads', async () => {
    let release: () => void = () => {}
    renderPage(async (path) => {
      if (new URLSearchParams(path.split('?')[1]).get('actor') === 'system') {
        await new Promise<void>((r) => { release = r })
        return pageOf([event({ action: 'tenant.provisioned' })])
      }
      return pageOf([event({ actor: 'sub-marta', action: 'organization.updated', entityType: 'organization' })])
    })
    expect(await screen.findAllByText('Alterou os dados da organização')).not.toHaveLength(0)

    fireEvent.change(nativeSelect(1), { target: { value: 'system' } })

    await waitFor(() => expect(screen.queryAllByText('Alterou os dados da organização')).toHaveLength(0))
    release()
    expect(await screen.findAllByText('Criou a conta da organização')).not.toHaveLength(0)
  })

  it('pages through long histories', async () => {
    const spy = renderPage(async (path) => {
      const page = Number(new URLSearchParams(path.split('?')[1]).get('page') ?? 0)
      return pageOf([event({ id: `e${page}` })], 45, page)
    })

    expect(await screen.findByText(/Página 1 de 3/)).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Anterior' }) as HTMLButtonElement).disabled).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Seguinte' }))

    expect(await screen.findByText(/Página 2 de 3/)).toBeTruthy()
    expect(lastQuery(spy).get('page')).toBe('1')
  })

  it('shows an error with a retry when the history cannot be read', async () => {
    let fail = true
    renderPage(async () => {
      if (fail) throw new ApiError(503, '/audit/events')
      return pageOf([event({})])
    })

    expect(await screen.findByText('Não conseguimos carregar estes dados')).toBeTruthy()
    fail = false
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findAllByText('Criou a conta da organização')).not.toHaveLength(0)
  })

  it('marks changes that stored AI-generated content', async () => {
    renderPage(async () =>
      pageOf([event({ provenance: { model: 'mistral-small', promptVersion: 'v1', sources: [], generatedAt: '2026-11-20T10:00:00Z' } })]),
    )
    expect(await screen.findByText('Gerado por IA')).toBeTruthy()
    expect(screen.getByText('Sugerido por IA (mistral-small).')).toBeTruthy()
  })

  it('shows the changes as a timeline, newest first, with the date in Portuguese (#25)', async () => {
    renderPage(async () =>
      pageOf([
        event({ actor: 'sub-marta', action: 'organization.updated', entityType: 'organization', occurredAt: '2026-11-20T10:30:00Z' }),
        event({ action: 'tenant.provisioned', occurredAt: '2026-11-19T09:00:00Z' }),
      ]),
    )

    const timeline = await screen.findByRole('list', { name: 'Histórico de alterações' })
    const [first, second] = within(timeline).getAllByRole('listitem')
    expect(first.textContent).toContain('Alterou os dados da organização')
    expect(first.textContent).toContain('Dados da organização')
    expect(within(first).getByText(/20\/11\/2026/).getAttribute('datetime')).toBe('2026-11-20T10:30:00Z')
    expect(second.textContent).toContain('Criou a conta da organização')
    expect(within(second).getByText('Sistema')).toBeTruthy()
  })

  it('offers "Riscos ↔ roadmap" after "Riscos" and shows only the risk entries that changed links (#20)', async () => {
    const ACTION = '3f1c9a2e-7b4d-4e8a-9c1f-2a6b8d0e4f13'
    const spy = renderPage(async () =>
      pageOf([
        event({ actor: RUI, action: 'risk.updated', entityType: 'risk', details: { changed: ['actions'], actionsAdded: [ACTION], actionsRemoved: [] } }),
        event({ actor: RUI, action: 'risk.updated', entityType: 'risk', details: { changed: ['impact'], levelBefore: 'low', level: 'high' } }),
      ]),
    )
    await screen.findAllByText('Ligou o risco a 1 ação do roadmap.')
    const values = [...nativeSelect(0).options].map((o) => o.value)
    expect(values.indexOf('risk-links')).toBe(values.indexOf('risk') + 1)
    expect([...nativeSelect(0).options].find((o) => o.value === 'risk-links')?.textContent).toBe('Riscos ↔ roadmap')

    fireEvent.change(nativeSelect(0), { target: { value: 'risk-links' } })

    await waitFor(() => expect(lastQuery(spy).get('entityType')).toBe('risk'))
    expect(lastQuery(spy).get('pageSize')).toBe('100')
    const timeline = await screen.findByRole('list', { name: 'Histórico de alterações' })
    await waitFor(() => expect(within(timeline).getAllByRole('listitem')).toHaveLength(1))
    const [link] = within(timeline).getAllByRole('listitem')
    expect(link.textContent).toContain('Alterou um risco')
    expect(link.textContent).toContain('Riscos ↔ roadmap')
    expect(screen.queryByText('Mudou: impacto.')).toBeNull()
    expect(document.body.textContent).not.toContain(ACTION)
  })

  it('says when a page of risk entries has no link changes, and does not count every risk change as one', async () => {
    renderPage(async (path) => {
      const page = Number(new URLSearchParams(path.split('?')[1]).get('page') ?? 0)
      const links = new URLSearchParams(path.split('?')[1]).get('pageSize') === '100'
      return links
        ? { items: [event({ action: 'risk.updated', entityType: 'risk', details: { changed: ['impact'] } })], page, pageSize: 100, total: 150 }
        : pageOf([event({})])
    })
    await screen.findAllByText('Criou a conta da organização')

    fireEvent.change(nativeSelect(0), { target: { value: 'risk-links' } })

    expect(await screen.findByText('Nenhuma ligação ao roadmap nesta página')).toBeTruthy()
    expect(screen.getByText('Página 1 de 2')).toBeTruthy()
    expect(screen.queryByText(/150 alterações/)).toBeNull()
  })

  it('says nothing matches when the only page of risk entries has no link changes', async () => {
    renderPage(async () => pageOf([event({ action: 'risk.registered', entityType: 'risk', details: { level: 'low', actionIds: [] } })]))
    await screen.findAllByText('Registou um risco')

    fireEvent.change(nativeSelect(0), { target: { value: 'risk-links' } })

    expect(await screen.findByText('Nenhuma alteração com estes filtros')).toBeTruthy()
  })

  it('takes the days as dd/mm/aaaa, whatever the browser\'s language (#46)', async () => {
    renderPage(async () => pageOf([]))
    await screen.findByText('Ainda não há alterações registadas')

    for (const name of [/Desde/, /Até/]) {
      const field = screen.getByRole('textbox', { name })
      expect(field.getAttribute('placeholder')).toBe('dd/mm/aaaa')
      expect(field.getAttribute('type')).not.toBe('date')
    }
  })
})

const REPLY = { id: 'c1', messages: [{ role: 'assistant', text: 'Resposta da IA sobre a página.', sources: [], organizationSources: [], notAnswered: false, heldForReview: false, createdAt: '2026-12-14T10:00:00Z' }] }

/** Wraps a fake `api` so the assistant's conversation answers too; the rest goes to [api]. */
const withAssistant = (api: (path: string, init?: RequestInit) => Promise<unknown>) => vi.fn(async (path: string, init?: RequestInit) => {
  if (path === '/assistant/conversations' && init?.method === 'POST') return { id: 'c1', messages: [] }
  if (path === '/assistant/conversations/c1/messages') return REPLY
  return api(path, init)
})

const askedText = (api: ReturnType<typeof vi.fn>): string => {
  const [, init] = api.mock.calls.find(([path]) => path === '/assistant/conversations/c1/messages')!
  return JSON.parse((init as RequestInit).body as string).text
}

describe('HistoryPage AI questions', () => {
  it('sends the question clicked to the assistant', async () => {
    const api = renderPage(withAssistant(async () => pageOf([event({})])))

    fireEvent.click(await screen.findByRole('button', { name: 'Quem mudou mais?' }))

    expect(await screen.findByText('Resposta da IA sobre a página.')).toBeTruthy()
    expect(askedText(api)).toMatch(/Quem fez mais alterações/)
  })

  it('does not offer it to someone who may not use the assistant', async () => {
    renderPage(withAssistant(async () => pageOf([event({})])), ME, knownNames, (resource) => resource !== 'conversation')

    await screen.findByRole('search', { name: 'Filtrar o histórico' })
    expect(screen.queryByRole('button', { name: 'Quem mudou mais?' })).toBeNull()
  })
})
