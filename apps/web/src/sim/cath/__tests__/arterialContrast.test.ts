import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { AortaModel } from '@/sim/cath/aortaCore'
import { loadCathCoreSync } from '@/sim/cath/core'
import { DEFAULT_TREE, type TreeSpec } from '@/sim/cath/coronaryCore'
import { lesionPoint } from '@/sim/cath/review/vesselTubes'
import { cineContrast } from '@/sim/cath/spike/arterialContrast'
import { prepareArteries } from '@/sim/cath/spike/cineArteries'
import { aortaRootSpheres, TEST_AORTA } from '@/sim/cath/spike/testAorta'
import { POINT_STRIDE } from '@/sim/cath/xray/vesselLayer'

beforeAll(() => {
  const wasm = fileURLToPath(new URL('../../../wasm/sim-cath/sim_cath_bg.wasm', import.meta.url))
  loadCathCoreSync(readFileSync(wasm))
})

function _prepare(overrides: Partial<TreeSpec> = {}) {
  const spec = { ...DEFAULT_TREE, lesions: [], twigs_pct: 100, ...overrides }
  const model = new AortaModel(TEST_AORTA)
  const core = model.coronaryTree(spec)
  model.dispose()
  const { cine, tree } = prepareArteries(core, spec, aortaRootSpheres(TEST_AORTA))
  const display = cineContrast(cine, core.branchOrigins, spec.lesions)
  return { core, tree, cine, display }
}

describe('冠動脈の走行に沿った透視の濃淡', () => {
  it('末端の手前から徐々に薄くなり、到達時間と元の濃度は同じ', () => {
    const { cine, core, display } = _prepare()
    for (const name of ['LAD', 'LCx', 'RCA']) {
      const { first, count } = cine.branches[core.names.indexOf(name)]!
      const at = (t: number) => display.density[first + Math.floor(count * t)]!
      expect(at(0.15)).toBeGreaterThan(at(0.45))
      expect(at(0.45)).toBeGreaterThan(at(0.8))
      expect(at(0.8)).toBeGreaterThan(0)
    }
    expect(cine.density.slice(0, core.density.length)).toEqual(core.density)
    expect(display.base.every((v, i) => i % POINT_STRIDE === 3 || v === cine.base[i])).toBe(true)
    expect(display.cross.every((v, i) => i % 2 || v === cine.cross[i])).toBe(true)
    expect(display.density.every((v, i) => v >= 0 && v <= cine.density[i]!)).toBe(true)
  })

  it('細い側枝を途中で再分岐させ、末端まで親と子の接合部で濃さをつなぐ', () => {
    let forks = 0
    let laterals = 0
    for (const seed of [1, 7, 13]) {
      const { core, cine, display, tree } = _prepare({ seed })
      const origins = new Set<number>()
      for (const [first, origin] of cine.terminalOrigins!) {
        expect(origins.has(origin)).toBe(false)
        origins.add(origin)
        expect(display.density[first]).toBe(display.density[origin])
        expect(display.cross[2 * first + 1]).toBe(display.cross[2 * origin + 1])
        const b = cine.branches.findIndex(p => origin >= p.first && origin < p.first + p.count)
        const parent = cine.branches[b]!
        if (origin === parent.first + parent.count - 1) continue
        if (origin >= tree.points) {
          expect(cine.terminalOrigins!.has(parent.first)).toBe(true)
          expect(display.density[first]).toBeGreaterThan(0)
          forks++
        } else if (/^(D[123]|M[123]|LAD|RD|LCx)$/.test(core.names[b]!)) laterals++
      }
    }
    expect(forks).toBeGreaterThan(0)
    expect(laterals).toBeGreaterThan(0)
  })

  it('別々の枝の病変と、その手前・遠位の比較区間を保つ', () => {
    const lesions = ['7', '12'].map(segment => ({ ...DEFAULT_TREE.lesions[0]!, segment }))
    const { core, cine, display } = _prepare({ lesions })
    for (const lesion of lesions) {
      const center = lesionPoint(core, lesion)!.index
      for (let i = center - 6; i <= center + 6; i++) {
        expect(display.density[i]).toBe(cine.density[i])
        expect(display.base[i * POINT_STRIDE + 3]).toBe(cine.base[i * POINT_STRIDE + 3])
      }
    }
  })
})
