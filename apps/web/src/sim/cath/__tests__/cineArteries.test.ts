import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { AortaModel } from '@/sim/cath/aortaCore'
import { HeartMotion, loadCathCoreSync } from '@/sim/cath/core'
import { DEFAULT_TREE, SEGMENT_LABELS, type TreeSpec } from '@/sim/cath/coronaryCore'
import { exploreAnatomy, exploreDoc, INITIAL_VIEW } from '@/sim/cath/explore/state'
import { posedAorta } from '@/sim/cath/heartPose'
import { caseAorta, caseRhythm, caseTree } from '@/sim/cath/quiz/caseDoc'
import {
  buildVesselGeometry,
  pointCoronaries,
  segmentPositions
} from '@/sim/cath/review/vesselTubes'
import { prepareArteries } from '@/sim/cath/spike/cineArteries'
import { aortaRootSpheres, TEST_AORTA } from '@/sim/cath/spike/testAorta'
import { fillContrastFrom, segmentRuns } from '@/sim/cath/spike/testTree'
import { POINT_STRIDE } from '@/sim/cath/xray/vesselLayer'

beforeAll(() => {
  const wasm = fileURLToPath(new URL('../../../wasm/sim-cath/sim_cath_bg.wasm', import.meta.url))
  loadCathCoreSync(readFileSync(wasm))
})

function _prepare(overrides: Partial<TreeSpec> = {}, aorta = TEST_AORTA) {
  const spec = { ...DEFAULT_TREE, ...overrides }
  const model = new AortaModel(aorta)
  const core = model.coronaryTree(spec)
  model.dispose()
  return { core, ...prepareArteries(core, spec, aortaRootSpheres(aorta)) }
}

describe('透視と 3D の末梢枝', () => {
  it('同じ種から同じ枝を作り、小枝を切ると追加しない', () => {
    const a = _prepare()
    expect(a.cine.base).toEqual(_prepare().cine.base)
    expect(a.cine.terminalOrigins!.size).toBeGreaterThan(0)
    const off = _prepare({ twigs_pct: 0 })
    expect(off.cine).toBe(off.tree)
  })

  it('後下行枝が短く十字部が混み合う場合も、空いた位置から後方中隔穿通枝を出す', () => {
    const doc = exploreDoc(664, exploreAnatomy(664, 'auto'), [], INITIAL_VIEW)
    const { core } = _prepare(caseTree(doc), posedAorta(caseAorta(doc), doc.anatomy.heart))
    const pd = core.branches[core.names.indexOf('RD')]!
    const septal = core.names.indexOf('posterior-septal')
    expect(septal).toBeGreaterThan(0)
    expect(core.branchOrigins[septal]).toBeGreaterThan(pd.first)
    expect(core.branchOrigins[septal]).toBeLessThan(pd.first + pd.count)
  })

  it.each([1, 7, 13, 181])('末梢枝が他の血管や分岐後の親と離れている（種%i）', seed => {
    // 種181では右冠動脈の近くを通る末梢枝が、収縮でさらに幹に近づく。
    const doc =
      seed === 181 ? exploreDoc(seed, exploreAnatomy(seed, 'auto'), [], INITIAL_VIEW) : null
    const { cine, tree, core } = doc
      ? _prepare(caseTree(doc), posedAorta(caseAorta(doc), doc.anatomy.heart))
      : _prepare({ seed, twigs_pct: 100 })
    const p = cine.base.slice()
    if (doc) {
      const motion = new HeartMotion(core.heart.frame, caseRhythm(doc))
      motion.setWall(core.wall.map)
      motion.displace(cine.base, POINT_STRIDE, Math.round(motion.cycleMs / 2), p)
      motion.dispose()
    }
    let minGap = Infinity
    for (const { first, count } of cine.branches.slice(tree.branches.length)) {
      const origin = cine.terminalOrigins!.get(first)!
      const parent = cine.branches.find(b => origin >= b.first && origin < b.first + b.count)!
      for (let i = first; i < first + count; i++) {
        const a = i * POINT_STRIDE
        for (let j = 0; j < first; j++) {
          if (
            i - first <= 3 &&
            j >= parent.first &&
            j < parent.first + parent.count &&
            Math.abs(j - origin) <= 5
          )
            continue
          const b = j * POINT_STRIDE
          const dx = p[a]! - p[b]!
          if (Math.abs(dx) > 8) continue
          const d = Math.hypot(dx, p[a + 1]! - p[b + 1]!, p[a + 2]! - p[b + 2]!)
          minGap = Math.min(minGap, d - p[a + 3]! - p[b + 3]!)
        }
      }
    }
    expect(Number.isFinite(minGap)).toBe(true)
    expect(minGap).toBeGreaterThanOrEqual(doc ? 0.8 : 1.19)
  })

  it('既存の走行と到達時刻を保ち、心膜内で親から先へ連続して細くなる', () => {
    const { cine, tree, shape, core } = _prepare()
    expect(cine.base.slice(0, tree.base.length)).toEqual(tree.base)
    expect(cine.cross.slice(0, tree.cross.length)).toEqual(tree.cross)
    expect(cine.density.slice(0, tree.points)).toEqual(tree.density)
    expect(cine.branches.slice(0, tree.branches.length)).toEqual(tree.branches)
    let third = 0
    for (const { first, count } of cine.branches.slice(tree.branches.length)) {
      const origin = cine.terminalOrigins!.get(first)!
      const parent = cine.branches.findIndex(b => origin >= b.first && origin < b.first + b.count)
      expect(origin).toBeLessThan(first)
      if (core.names[parent] === 'twig2') third++
      const a = first * POINT_STRIDE
      const b = origin * POINT_STRIDE
      expect(cine.base.slice(a, a + 3)).toEqual(cine.base.slice(b, b + 3))
      expect(cine.base[a + 4]).toBe(cine.base[b + 4])
      expect(cine.base[a + 3]!).toBeLessThanOrEqual(cine.base[b + 3]!)
      for (let i = first + 1; i < first + count; i++) {
        const k = i * POINT_STRIDE
        const delta = [0, 1, 2].map(
          axis => cine.base[k + axis]! - cine.base[k + axis - POINT_STRIDE]!
        )
        expect(Math.hypot(...delta)).toBeCloseTo(1, 4)
        expect(cine.side[i]).toBe(cine.side[origin])
        expect(cine.segments[i]).toBe(0)
        expect(cine.base[k + 3]!).toBeLessThan(cine.base[k - POINT_STRIDE + 3]!)
        expect(cine.base[k + 4]!).toBeGreaterThan(cine.base[k - POINT_STRIDE + 4]!)
        expect(shape.contains([...cine.base.slice(k, k + 3)], cine.base[k + 3]!)).toBe(true)
      }
    }
    expect(third).toBeGreaterThan(0)
  })

  it('閉塞の先に順行性の造影を足さず、反対側からの流れだけを受け継ぐ', () => {
    const { cine } = _prepare({
      lesions: [
        {
          ...DEFAULT_TREE.lesions[0]!,
          kind: 'cto',
          severity_pct: 100,
          cto: {
            stump: 'blunt',
            bend_gt45: false,
            calcification: 'none',
            bridging: 0,
            collaterals: [
              { kind: 'septal', donor: '4PD', recipient: '8', werner_cc: 2, rentrop: 3 }
            ]
          }
        }
      ]
    })
    const source = {
      inlet: new Float32Array(1000).fill(1),
      flowTime: Float32Array.from({ length: 1000 }, (_, i) => i * 10)
    }
    const left = cine.base.slice()
    const right = cine.base.slice()
    fillContrastFrom(cine, { lca: source }, 8, left)
    fillContrastFrom(cine, { rca: source }, 8, right)
    let filled = 0
    for (const [first, origin] of cine.terminalOrigins!) {
      if (cine.side[origin] || cine.base[origin * POINT_STRIDE + 4]! < 1e8) continue
      expect(left[first * POINT_STRIDE + 4]).toBe(0)
      expect(cine.cross[2 * first]).toBe(cine.cross[2 * origin])
      if (cine.cross[origin * 2]! >= 1e8) continue
      expect(right[first * POINT_STRIDE + 4]!).toBeGreaterThan(0)
      expect(cine.cross[2 * first + 2]!).toBeGreaterThan(cine.cross[2 * first]!)
      filled++
    }
    expect(filled).toBeGreaterThan(0)
  })

  it('左優位の側枝と番号のない中間枝を延ばし、前下行枝と後下行枝の長さを保つ', () => {
    const { core, tree, cine } = _prepare({ seed: 0, dominance: 'left', ramus: 1 })
    const tips = new Set(cine.terminalOrigins!.values())
    const extended = core.names.filter((_, i) => {
      const branch = tree.branches[i]!
      return tips.has(branch.first + branch.count - 1)
    })
    expect(extended).toEqual(expect.arrayContaining(['CP', 'CI', 'RM']))
    expect(extended).not.toContain('CD')
    expect(extended).not.toContain('LAD')
  })

  it('末端に病変を置いたときは、その先へ延長しない', () => {
    const plain = _prepare({ lesions: [] }).cine
    const tip = segmentRuns(plain).get(SEGMENT_LABELS.indexOf('9'))!.at(-1)!
    expect([...plain.terminalOrigins!.values()]).toContain(tip)
    const { cine } = _prepare({
      lesions: [{ ...DEFAULT_TREE.lesions[0]!, segment: '9', position_pct: 97 }]
    })
    expect([...cine.terminalOrigins!.values()]).not.toContain(tip)
  })

  it('3D の色を親から引き継ぎ、病変を置く点と主枝のみの表示を変えない', () => {
    const { cine, core } = _prepare()
    const display = { ...cine, points: cine.base }
    expect(segmentPositions(display)).toEqual(segmentPositions(core))
    const colors = pointCoronaries(display)
    for (const [first, parent] of cine.terminalOrigins!) expect(colors[first]).toBe(colors[parent])
    const before = buildVesselGeometry(core, true)
    const after = buildVesselGeometry(display, true)
    expect(after.getAttribute('position').array).toEqual(before.getAttribute('position').array)
    before.dispose()
    after.dispose()
  })
})
