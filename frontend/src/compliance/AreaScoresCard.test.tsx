import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { AreaScoresBody } from './AreaScoresCard'
import { AREA_EXPLANATION, frameworkAreas, type AreaScores, type FrameworkWithAreas } from './areaScores'

afterEach(cleanup)

const AREAS: AreaScores = {
  mappingVersion: 1,
  engineVersion: 'controls-1',
  unmappedControls: 0,
  areas: [
    { area: 'people', coverage: 0.5, evaluatedControls: 4, compliantControls: 2 },
    { area: 'technology', coverage: 0.666, evaluatedControls: 3, compliantControls: 2 },
    { area: 'processes', coverage: null, evaluatedControls: 0, compliantControls: 0 },
  ],
}

const framework = (id: string, areas?: AreaScores | null): FrameworkWithAreas => ({
  framework: id, catalogueVersion: 1, assessmentId: 'a1', engineVersion: 'controls-1', coverage: 0.6, openGaps: 3,
  validatedAt: '2026-11-28T10:00:00Z', areas,
})

describe('frameworkAreas', () => {
  it('rounds down like the overall coverage and says plainly when an area has nothing evaluated', () => {
    const [nis2] = frameworkAreas([framework('nis2-qnrcs', AREAS)])

    expect(nis2!.bars.map((b) => [b.label, b.percent, b.text])).toEqual([
      ['Pessoas', 50, '50%'], ['Tecnologia', 66, '66%'], ['Processos', null, '—'],
    ])
    expect(nis2!.bars.map((b) => b.detail)).toEqual(['2 de 4 medidas cumpridas', '2 de 3 medidas cumpridas', 'Sem medidas avaliadas'])
  })

  it('leaves out a framework without an area score, and says a single measure in the singular', () => {
    const one: AreaScores = { ...AREAS, areas: [{ area: 'people', coverage: 1, evaluatedControls: 1, compliantControls: 1 }] }

    expect(frameworkAreas([framework('soc-cmm'), framework('x', null)])).toEqual([])
    expect(frameworkAreas([framework('nis2-qnrcs', one)])[0]!.bars[0]!.detail).toBe('1 de 1 medida cumprida')
  })
})

describe('AreaScoresBody', () => {
  it('shows three bars with plain labels and the line that no AI is involved', () => {
    render(<AreaScoresBody frameworks={[framework('nis2-qnrcs', AREAS)]} />)

    const bars = screen.getAllByRole('progressbar')
    expect(bars.map((b) => b.getAttribute('aria-valuenow'))).toEqual(['50', '66'])
    expect(screen.getByText('Pessoas')).toBeTruthy()
    expect(screen.getByText('Tecnologia')).toBeTruthy()
    expect(screen.getByText('Processos')).toBeTruthy()
    expect(screen.getByText('Sem medidas avaliadas')).toBeTruthy()
    expect(screen.getByText(AREA_EXPLANATION).textContent).toContain('sem inteligência artificial')
    // One framework: no heading repeating its name.
    expect(screen.queryByRole('heading')).toBeNull()
  })

  it('names each framework when there are several', () => {
    render(<AreaScoresBody frameworks={[framework('nis2-qnrcs', AREAS), framework('essential-practices', AREAS)]} />)

    const nis2 = screen.getByRole('region', { name: 'Áreas de NIS2 (QNRCS)' })
    expect(within(nis2).getByRole('heading', { name: 'NIS2 (QNRCS)' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Áreas de Boas práticas essenciais' })).toBeTruthy()
  })

  it('says there is no score when the engine gave none', () => {
    render(<AreaScoresBody frameworks={[framework('nis2-qnrcs')]} />)

    expect(screen.getByText('Ainda não há pontuação por área para esta avaliação.')).toBeTruthy()
    expect(screen.queryByRole('progressbar')).toBeNull()
  })
})
