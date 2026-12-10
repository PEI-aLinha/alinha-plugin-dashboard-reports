import { afterEach, describe, expect, it, vi } from 'vitest'
import { exportReport } from './report'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** A fetch that answers a PDF, and the blobs the browser was asked to save. */
function pdfResponse(status = 200) {
  const saved: Blob[] = []
  URL.createObjectURL = vi.fn((blob: Blob) => {
    saved.push(blob)
    return 'blob:report'
  })
  URL.revokeObjectURL = vi.fn()
  const fetchFn = vi.fn(async () => new Response('%PDF-1.7', { status, headers: { 'Content-Type': 'application/pdf' } }))
  return { fetchFn: fetchFn as unknown as typeof fetch, calls: fetchFn, saved }
}

describe('exportReport (dashboard-reports#5)', () => {
  it('downloads the PDF with the session cookie and the organization it is for', async () => {
    const { fetchFn, calls, saved } = pdfResponse()

    await exportReport('t-acme', 'relatorio-de-conformidade-acme.pdf', fetchFn)

    expect(calls).toHaveBeenCalledWith('/api/dashboard-reports/export', {
      credentials: 'include',
      redirect: 'manual',
      headers: { 'X-Alinha-Tenant': 't-acme' },
    })
    expect(saved).toHaveLength(1)
    expect(saved[0]!.type).toBe('application/pdf')
  })

  it('sends no tenant header outside an organization, and fails with the status the server answered', async () => {
    const { fetchFn, calls } = pdfResponse(409)

    await expect(exportReport(null, 'relatorio.pdf', fetchFn)).rejects.toMatchObject({ status: 409 })
    expect(calls).toHaveBeenCalledWith('/api/dashboard-reports/export', expect.objectContaining({ headers: {} }))
  })
})
