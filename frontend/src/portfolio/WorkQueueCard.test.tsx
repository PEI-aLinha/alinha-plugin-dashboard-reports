import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
import { WorkQueueCard } from './WorkQueueCard'
import type { WorkItem } from './workQueue'

const item = (n: number, type: WorkItem['type'] = 'overdue'): WorkItem => ({
  id: `i${n}`, tenantId: `t${n}`, client: `Cliente ${n}`, type, title: `Ação ${n}`, why: 'porque sim',
  ageDays: null, to: `/portfolio/c${n}`, label: 'Abrir', owner: null, dueOn: null, assignTo: null,
} as unknown as WorkItem)

const renderCard = (queue: WorkItem[]) => render(<MemoryRouter><WorkQueueCard queue={queue} clients={queue.length} /></MemoryRouter>)

describe('WorkQueueCard paging', () => {
  afterEach(cleanup)

  it('shows ten items and a pager when the queue is longer', () => {
    renderCard(Array.from({ length: 25 }, (_, i) => item(i + 1)))
    expect(screen.getAllByRole('listitem')).toHaveLength(10)
    expect(screen.getByText('1–10 de 25')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Página seguinte' }))
    expect(screen.getByText('11–20 de 25')).toBeTruthy()
  })

  it('goes back to the first page when the filter changes', () => {
    const queue = [...Array.from({ length: 15 }, (_, i) => item(i + 1, 'overdue')), ...Array.from({ length: 12 }, (_, i) => item(i + 20, 'inactive'))]
    renderCard(queue)
    fireEvent.click(screen.getByRole('button', { name: 'Página seguinte' }))
    fireEvent.click(screen.getByRole('button', { name: /Inativos|Sem atividade/ }))
    expect(screen.getByText('1–10 de 12')).toBeTruthy()
  })

  it('has no pager for a short queue', () => {
    renderCard([item(1), item(2)])
    expect(screen.queryByRole('navigation', { name: 'Páginas' })).toBeNull()
  })
})
