import { coveragePercent, coverageText, frameworkLabel, type DashboardFramework } from './compliance'

/** The three areas, as the Compliance Engine names them (`areas-v<n>.yaml`), in the order the page shows them. */
export type AreaId = 'people' | 'technology' | 'processes'

/** `ClientDashboardAreas` in the contract; declared here until the generated client carries it. */
export interface AreaScores {
  mappingVersion: number
  engineVersion: string
  unmappedControls: number
  areas: { area: AreaId; coverage: number | null; evaluatedControls: number; compliantControls: number }[]
}

/** A framework of the dashboard with its optional area score (absent or null when the engine has none for it). */
export type FrameworkWithAreas = DashboardFramework & { areas?: AreaScores | null }

/** Plain labels, never the id on screen. */
export const AREA_LABELS: Record<AreaId, string> = {
  people: 'Pessoas',
  technology: 'Tecnologia',
  processes: 'Processos',
}

/** What the card says about how the figures come about: computed by fixed rules, never by AI (RNF05, AI Act). */
export const AREA_EXPLANATION =
  'Cada barra mostra a parte das medidas desta área que já cumpre. É calculada pelas regras da plataforma, a partir das ' +
  'respostas e das verificações automáticas, sem inteligência artificial.'

export interface AreaBar {
  area: AreaId
  label: string
  /** Whole percentage, rounded down as the overall coverage; null when no measure of the area was evaluated. */
  percent: number | null
  /** "62%", or "—" when unknown. */
  text: string
  /** "3 de 5 medidas cumpridas", or "Sem medidas avaliadas". */
  detail: string
}

export interface FrameworkAreas {
  framework: string
  label: string
  bars: AreaBar[]
}

const bar = (a: AreaScores['areas'][number]): AreaBar => ({
  area: a.area,
  label: AREA_LABELS[a.area] ?? 'Outra área',
  percent: a.coverage === null ? null : coveragePercent(a.coverage),
  text: coverageText(a.coverage),
  detail: a.evaluatedControls === 0
    ? 'Sem medidas avaliadas'
    : `${a.compliantControls} de ${a.evaluatedControls} ${a.evaluatedControls === 1 ? 'medida cumprida' : 'medidas cumpridas'}`,
})

/** The frameworks that have an area score, each with its three bars; frameworks without one are left out. */
export function frameworkAreas(frameworks: readonly FrameworkWithAreas[]): FrameworkAreas[] {
  return frameworks.flatMap((f) =>
    f.areas ? [{ framework: f.framework, label: frameworkLabel(f.framework), bars: f.areas.areas.map(bar) }] : [],
  )
}
