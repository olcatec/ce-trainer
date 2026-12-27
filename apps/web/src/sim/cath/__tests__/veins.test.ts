import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Vector3 } from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import { AortaModel } from '@/sim/cath/aortaCore'
import { loadCathCoreSync } from '@/sim/cath/core'
import { DEFAULT_TREE, type Dominance } from '@/sim/cath/coronaryCore'
import { TEST_AORTA } from '@/sim/cath/spike/testAorta'
import { INLET_STEP_MS, LOOP_SECONDS, type ContrastSources } from '@/sim/cath/spike/testTree'
import { venousContrast } from '@/sim/cath/spike/veinLayer'
import { prepareVenousReturn } from '@/sim/cath/spike/venousReturn'
import { POINT_STRIDE } from '@/sim/cath/xray/vesselLayer'

beforeAll(() => {
  const wasm = fileURLToPath(new URL('../../../wasm/sim-cath/sim_cath_bg.wasm', import.meta.url))
  loadCathCoreSync(readFileSync(wasm))
})

function _veins(dominance: Dominance) {
  const model = new AortaModel(TEST_AORTA)
  const veins = model.coronaryTree({ ...DEFAULT_TREE, dominance }).veins
  model.dispose()
  return veins
}

function _source(scale: number) {
  const n = (LOOP_SECONDS * 1000) / INLET_STEP_MS
  const flowTime = Float32Array.from({ length: n }, (_, i) => i * INLET_STEP_MS)
  const inlet = flowTime.map(ms => (ms >= 800 && ms < 4200 ? scale : 0))
  return { flowTime, inlet }
}

function _testFlow(dominance: Dominance) {
  const flow = prepareVenousReturn(_veins(dominance))
  const fill = venousContrast(flow)
  return {
    paths: flow.paths,
    render: (sources: ContrastSources, seconds: number) => {
      const p = flow.points.slice()
      fill(sources, seconds, p)
      return p.filter((_, i) => i % POINT_STRIDE === 4)
    }
  }
}

describe('冠静脈洞から右心房への造影', () => {
  it.each(['right', 'balanced', 'left'] as const)(
    '%s で口の位置と遅れを保ち、断面と濃さを滑らかにつなぐ',
    dominance => {
      const veins = _veins(dominance)
      const { points, density, paths } = prepareVenousReturn(veins)
      const pos = (i: number) => new Vector3().fromArray(points, i * POINT_STRIDE)
      const radius = (i: number) => points[i * POINT_STRIDE + 3]!
      const time = (i: number) => points[i * POINT_STRIDE + 4]!
      expect(paths).toHaveLength(2)
      for (const [b, { first, count, outlet }] of paths.entries()) {
        const vein = veins.list[b]!
        const last = first + count - 1
        const end = (vein.first + vein.count - 1) * POINT_STRIDE
        expect(points.slice(outlet * POINT_STRIDE, (outlet + 1) * POINT_STRIDE)).toEqual(
          veins.points.slice(end, end + POINT_STRIDE)
        )
        expect(density[first]).toBe(0)
        expect(density[last]).toBe(0)
        const body = density.slice(first + 5, outlet - 5)
        expect(Math.max(...body)).toBeGreaterThan(1.2 * Math.min(...body))
        expect(Math.max(...body)).toBeLessThan(veins.density[vein.first]!)
        expect(density[outlet]!).toBeGreaterThan(0)
        expect(density[outlet + 1]!).toBeGreaterThan(density[outlet]! * 0.8)
        const inDir = pos(outlet).sub(pos(outlet - 1))
        const outDir = pos(outlet + 1).sub(pos(outlet))
        expect(inDir.angleTo(outDir)).toBeLessThan(0.05)
        for (let i = outlet + 1; i <= last; i++) {
          expect(time(i)).toBeGreaterThan(time(i - 1))
          expect(radius(i)).toBeGreaterThan(radius(i - 1))
          expect(density[i]!).toBeLessThan(density[i - 1]!)
        }
      }
    }
  )

  it('片側・両側の注入を分け、シークや次のループに造影剤を持ち越さない', () => {
    const { paths, render } = _testFlow('right')
    const lca = _source(1)
    const rca = _source(0.4)
    const left = render({ lca }, 6)
    const right = render({ rca }, 6)
    const both = render({ lca, rca }, 6)
    for (const { first, count, drains, outlet } of paths) {
      const active = drains === 1 ? left : right
      const other = drains === 1 ? right : left
      expect(active[outlet]!).toBeGreaterThan(0)
      expect(Math.max(...other.slice(first, first + count))).toBe(0)
      expect(both.slice(first, first + count)).toEqual(active.slice(first, first + count))
    }
    expect(Math.max(...render({ lca, rca }, 0.8))).toBe(0)
    expect(Math.max(...render({ lca, rca }, LOOP_SECONDS - 0.01))).toBeLessThan(0.0001)
    expect(Math.max(...render({ lca, rca }, LOOP_SECONDS))).toBe(0)
    expect(render({ lca }, LOOP_SECONDS + 6)).toEqual(left)
    expect(Math.max(...render({}, 6))).toBe(0)
  })

  it('左優位なら中心静脈も左から戻り、短い経路の流出を長い経路に合わせて遅らせない', () => {
    const { paths, render } = _testFlow('left')
    const lca = _source(1)
    const early = render({ lca }, 2.6)
    const [great, middle] = paths
    expect(early[middle!.outlet + 1]!).toBeGreaterThan(0)
    expect(early[great!.outlet + 1]!).toBeLessThan(early[middle!.outlet + 1]! * 0.05)
    expect(Math.max(...render({ rca: lca }, 5))).toBe(0)
  })
})
