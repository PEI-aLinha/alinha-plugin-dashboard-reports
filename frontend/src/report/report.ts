import { ApiError } from '@alinha/plugin-sdk'

/** `GET /api/dashboard-reports/export` (dashboard-reports#5). */
export const REPORT_PATH = '/api/dashboard-reports/export'
/** The organization a call is for, as the shell sends it on every `host.api` call. */
const TENANT_HEADER = 'X-Alinha-Tenant'

/**
 * Downloads the organization's compliance report as a PDF (dashboard-reports#5): refused by the server with a 409
 * until the consultant validates the results. `host.api` reads JSON only, so the file is fetched with the session
 * cookie and the current organization's header, exactly as `host.api` does for every call.
 */
export async function exportReport(
  tenantId: string | null,
  filename: string,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  const response = await fetchFn(REPORT_PATH, {
    credentials: 'include',
    redirect: 'manual',
    headers: tenantId ? { [TENANT_HEADER]: tenantId } : {},
  })
  if (!response.ok) throw new ApiError(response.status, REPORT_PATH)
  const url = URL.createObjectURL(await response.blob())
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}
