import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Mesh, Scene } from 'three'
import { parse } from 'yaml'
import { beforeAll, describe, expect, it } from 'vitest'
import { AortaModel } from '@/sim/cath/aortaCore'
import { loadCathCoreSync } from '@/sim/cath/core'
import { posedAorta } from '@/sim/cath/heartPose'
import { caseAorta, caseTree, parseCathCase } from '@/sim/cath/quiz/caseDoc'
import { bestViews } from '@/sim/cath/quiz/bestViews'
import { caseVariant, VARIANT_COUNT } from '@/sim/cath/quiz/variants'
import { lesionPoint } from '@/sim/cath/review/vesselTubes'
import { cineContrast } from '@/sim/cath/spike/arterialContrast'
import { lesionMargins, taperArterialTips } from '@/sim/cath/spike/arterialTips'
import { BLUSH, createBlushLayer } from '@/sim/cath/spike/blushLayer'
import { prepareArteries } from '@/sim/cath/spike/cineArteries'
import { aortaRootSpheres } from '@/sim/cath/spike/testAorta'
import { fillContrastFrom, segmentRuns, treeFromCore } from '@/sim/cath/spike/testTree'
import { POINT_STRIDE } from '@/sim/cath/xray/vesselLayer'

beforeAll(() => {
  const wasm = fileURLToPath(new URL('../../../wasm/sim-cath/sim_cath_bg.wasm', import.meta.url))
  loadCathCoreSync(readFileSync(wasm))
})

function _prepare(id: string, k = 0, twigs?: number) {
  const file = new URL('../../../../../../scenarios/cath/' + id + '.yaml', import.meta.url)
  const doc = caseVariant(parseCathCase(JSON.stringify(parse(readFileSync(file, 'utf8')))), k)
  const spec = caseTree(doc)
  if (twigs !== undefined) spec.twigs_pct = twigs
  const aorta = posedAorta(caseAorta(doc), doc.anatomy.heart)
  const model = new AortaModel(aorta)
  try {
    const core = model.coronaryTree(spec)
    const { cine } = prepareArteries(core, spec, aortaRootSpheres(aorta))
    const display = taperArterialTips(cine, core.branchOrigins, lesionMargins(cine, spec.lesions))
    return { core, cine, display, doc }
  } finally {
    model.dispose()
  }
}

describe('造影での冠動脈の終わり方', () => {
  it.each([
    ['ca-025', 0, 0],
    ['ca-026', 0, 100],
    ['ca-006', 0, 95],
    ['ca-008', 29, 70],
    ['ca-018', 11, 80]
  ] as const)('%s の分岐と病変を保ち、自由端を滑らかに消す', (id, k, twigs) => {
    const { core, cine, display, doc } = _prepare(id, k, twigs)
    const origins = new Set([...core.branchOrigins, ...(cine.terminalOrigins?.values() ?? [])])
    const source = {
      inlet: new Float32Array(1000).fill(1),
      flowTime: Float32Array.from({ length: 1000 }, (_, i) => i * 10)
    }
    const filled = display.base.slice()
    fillContrastFrom(display, { lca: source, rca: source }, 8, filled)
    const radius = (i: number) => display.base[i * POINT_STRIDE + 3]!
    for (const { first, count } of cine.branches) {
      const end = first + count - 1
      if (origins.has(end)) continue
      // 内腔は残す。最後の分岐が近くても短い区間で針状に絞らない。
      const before = cine.base[end * POINT_STRIDE + 3]!
      expect(radius(end)).toBeGreaterThanOrEqual(0.8 * before - 1e-6)
      expect(radius(end)).toBeLessThan(before)
      expect(display.density[end]).toBe(0)
      expect(display.cross[2 * end + 1]).toBe(0)
      expect(filled[end * POINT_STRIDE + 4]).toBe(0)
      expect(radius(end - 1)).toBeGreaterThan(0)
      expect(radius(end - 1)).toBeLessThan(radius(end - 2))
      expect(display.density[end - 1]!).toBeLessThan(cine.density[end - 1]!)
    }
    for (const lesion of doc.lesions) origins.add(lesionPoint(core, lesion)!.index)
    for (const i of origins) {
      if (i < 0) continue
      expect(radius(i)).toBe(cine.base[i * POINT_STRIDE + 3])
      expect(display.density[i]).toBe(cine.density[i])
      expect(display.cross[i * 2 + 1]).toBe(cine.cross[i * 2 + 1])
    }
    expect(display.base.every((v, i) => i % POINT_STRIDE === 3 || v === cine.base[i])).toBe(true)
    expect(display.cross.every((v, i) => i % 2 || v === cine.cross[i])).toBe(true)
  })

  it('ca-006 の左冠動脈造影で側副血行路から染まる #4PD の心筋も末端で薄くなる', () => {
    const { core, cine, doc } = _prepare('ca-006')
    const display = cineContrast(cine, core.branchOrigins, caseTree(doc).lesions)
    const scene = new Scene()
    const tree = treeFromCore(core)
    const layer = createBlushLayer(scene, tree, display)
    try {
      const tissue = new Float32Array(1000).fill(1)
      const flow = Float32Array.from(tissue, (_, i) => i * 10)
      layer.update(tree.base, 'lca', tissue, flow, 8)
      const blush = scene.children.find((m): m is Mesh => m instanceof Mesh)!
      const conc = blush.geometry.getAttribute('iConc')
      const pd = core.names.indexOf('RD')
      const branches = core.branches
        .slice(0, pd + 1)
        .filter(b => core.points[b.first * POINT_STRIDE + 3]! >= BLUSH.minRadiusMm)
      expect(branches.at(-1)).toBe(core.branches[pd])
      const last = branches.reduce((n, branch) => n + branch.count - 1, 0) - 1
      expect(conc.getX(last)).toBeGreaterThan(0)
      expect(conc.getY(last)).toBe(0)
      const septals = core.branches.filter((_, b) => core.names[b] === 'posterior-septal')
      expect(septals.length).toBeGreaterThan(0)
      expect(display.cross.every((v, i) => v >= 0 && v <= cine.cross[i]!)).toBe(true)
      expect(display.cross.every((v, i) => i % 2 || v === cine.cross[i])).toBe(true)
      for (const [first, origin] of cine.terminalOrigins!)
        expect(display.cross[2 * first + 1]).toBe(display.cross[2 * origin + 1])
      for (const { first, count } of septals) {
        expect(display.base[first * POINT_STRIDE + 4]).toBeGreaterThanOrEqual(1e8)
        expect(display.cross[2 * first + 1]).toBeGreaterThan(0)
        expect(display.cross[2 * (first + count - 1) + 1]).toBe(0)
      }
    } finally {
      layer.dispose()
    }
  })

  it('隣の枝と区域番号が同じでも、病変を置く最初の枝だけを使う', () => {
    const tree = {
      branches: [
        { first: 0, count: 3 },
        { first: 3, count: 2 }
      ],
      segments: new Uint8Array([11, 11, 11, 11, 11])
    }
    expect(segmentRuns(tree).get(11)).toEqual([0, 1, 2])
  })

  it.each([
    ['ca-015', '4PD', 'RD', 8],
    ['ca-016', '4AV', 'RCA', 7],
    ['ca-019', '15', 'CD', 8]
  ] as const)(
    '%s の全走行で #%s の狭窄前後の径が戻り、2方向で狭窄が重ならない',
    (id, segment, name, recovery) => {
      for (let k = 0; k < VARIANT_COUNT; k++) {
        const { core, display, doc } = _prepare(id, k)
        const lesion = doc.lesions[0]!
        expect(lesion.segment).toBe(segment)
        const branch = core.branches[core.names.indexOf(name)]!
        const at = lesionPoint(core, lesion)!.index
        const radius = (i: number) => display.base[i * POINT_STRIDE + 3]!
        expect(at - branch.first).toBeGreaterThanOrEqual(8)
        expect(branch.first + branch.count - 1 - at).toBeGreaterThanOrEqual(12)
        const ratio = radius(at) / radius(at - 6)
        expect(ratio).toBeGreaterThan(0.08)
        expect(ratio).toBeLessThan(0.12)
        expect(radius(at + 6)).toBeGreaterThan(recovery * radius(at))
        // 偏心狭窄や狭窄の中心に近い分岐でも、枝の開始点が親の内腔から離れない。
        for (const [b, origin] of core.branchOrigins.entries()) {
          if (Math.abs(origin - at) > 3) continue
          const first = core.branches[b]!.first
          const gap = Math.hypot(
            ...[0, 1, 2].map(
              d => core.points[first * POINT_STRIDE + d]! - core.points[origin * POINT_STRIDE + d]!
            )
          )
          expect(gap).toBeLessThanOrEqual(radius(origin) + 1e-5)
        }
        expect(display.density[at + 6]).toBeGreaterThan(0)
        expect(display.base[(at + 6) * POINT_STRIDE + 4]!).toBeLessThan(1e8)
        const views = bestViews(core, lesion)
        expect(views).toHaveLength(2)
        for (const v of views) expect(v.overlap).toBe(0)
      }
    }
  )
})
