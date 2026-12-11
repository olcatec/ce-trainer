import { describe, expect, it } from 'vitest'
import { FrameStats } from '../../spike/frameStats'
import { buildTestTree, fillContrast } from '../../spike/testTree'
import {
  aimCarmCamera,
  angleLabel,
  beamDirection,
  createCarmCamera,
  fieldAngle,
  pixelSizeAtIso,
  sourcePosition
} from '../carmCamera'
import { PARAM_GROUPS, parseParams } from '../../lab/labControls'
import { decodeMeter } from '../extras'
import { DEFAULT_PARAMS } from '../params'
import { gaussianWeights } from '../passes'
import { POINT_STRIDE } from '../vesselLayer'

describe('C アームの幾何', () => {
  it('正面(AP)は背中側から胸側へ。LAO は患者の左へ、頭側は上へ傾く', () => {
    const ap = beamDirection({ lao: 0, cranial: 0 })
    expect([ap.x, ap.y, ap.z].map(v => Math.round(v * 1000) / 1000)).toEqual([0, -1, 0])
    expect(beamDirection({ lao: 30, cranial: 0 }).x).toBeGreaterThan(0)
    expect(beamDirection({ lao: -30, cranial: 0 }).x).toBeLessThan(0)
    expect(beamDirection({ lao: 0, cranial: 30 }).z).toBeGreaterThan(0)
    expect(beamDirection({ lao: 40, cranial: -25 }).length()).toBeCloseTo(1, 6)
  })

  it('線源はアイソセンターから 780 mm。画角は約 9°、アイソセンターで約 0.24 mm/画素', () => {
    expect(sourcePosition({ lao: 50, cranial: 30 }, DEFAULT_PARAMS).length()).toBeCloseTo(780, 3)
    expect(fieldAngle(DEFAULT_PARAMS)).toBeCloseTo(8.95, 1)
    expect(pixelSizeAtIso(DEFAULT_PARAMS)).toBeCloseTo(0.238, 2)
  })

  it('アイソセンターは画像の中心に写り、頭側は画像の上に写る', () => {
    const camera = createCarmCamera(DEFAULT_PARAMS)
    aimCarmCamera(camera, { lao: -30, cranial: -25 }, DEFAULT_PARAMS)
    camera.updateProjectionMatrix()
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert()
    const project = (x: number, y: number, z: number) =>
      sourcePosition({ lao: 0, cranial: 0 }, DEFAULT_PARAMS).set(x, y, z).project(camera)
    const center = project(0, 0, 0)
    expect(Math.abs(center.x)).toBeLessThan(1e-6)
    expect(Math.abs(center.y)).toBeLessThan(1e-6)
    expect(project(0, 0, 30).y).toBeGreaterThan(0)
  })

  it('コアと同じ投影(crates/sim-cath/src/carm.rs の matches_the_renderer_fixture と同じ数)', () => {
    const camera = createCarmCamera(DEFAULT_PARAMS)
    const pixel = (angles: { lao: number; cranial: number }, x: number, y: number, z: number) => {
      aimCarmCamera(camera, angles, DEFAULT_PARAMS)
      camera.updateProjectionMatrix()
      camera.matrixWorldInverse.copy(camera.matrixWorld).invert()
      const ndc = sourcePosition(angles, DEFAULT_PARAMS).set(x, y, z).project(camera)
      // 表示は左右を反転し(検出器の側から見る)、画素は左上が原点
      return [(1 - (ndc.x + 1) / 2) * 512, (1 - (ndc.y + 1) / 2) * 512]
    }
    const p = pixel({ lao: 50, cranial: 30 }, 10, -20, 30)
    const q = pixel({ lao: -30, cranial: -25 }, -15, 25, -40)
    expect(p[0]).toBeCloseTo(220.2087, 2)
    expect(p[1]).toBeCloseTo(192.7217, 2)
    expect(q[0]).toBeCloseTo(149.6564, 2)
    expect(q[1]).toBeCloseTo(432.1907, 2)
  })

  it('角度の表示', () => {
    expect(angleLabel({ lao: -30, cranial: -25 })).toBe('RAO 30 / CAU 25')
    expect(angleLabel({ lao: 50, cranial: 30 })).toBe('LAO 50 / CRA 30')
  })
})

describe('画像の流れの部品', () => {
  it('ぼけの重みは合計 1', () => {
    const [center, near, far] = gaussianWeights(0.8)
    expect(center + 2 * near + 2 * far).toBeCloseTo(1, 6)
    expect(center).toBeGreaterThan(near)
  })

  it('コマの統計: fps・遅れたコマ', () => {
    const stats = new FrameStats(100)
    for (let i = 0; i <= 30; i++) stats.add(i * 50 + (i === 20 ? 120 : 0), 2)
    const summary = stats.summary()
    expect(summary.frames).toBe(31)
    expect(summary.late).toBe(1)
    expect(summary.renderMs).toBe(2)
    expect(summary.fps).toBeGreaterThan(18)
  })
})

describe('調整の画面の数値', () => {
  it('レンダラーの数値は、画像の大きさと C アームの幾何を除いて、すべて調整できる', () => {
    const shown = PARAM_GROUPS.flatMap(group => group.controls.map(control => control.key))
    expect(new Set(shown).size).toBe(shown.length)
    const fixed = ['size', 'sourceToIso', 'sourceToDetector']
    expect([...shown, ...fixed].sort()).toEqual(Object.keys(DEFAULT_PARAMS).sort())
    // 既定の値は、スライダーの範囲の中にある
    for (const control of PARAM_GROUPS.flatMap(group => group.controls)) {
      expect(DEFAULT_PARAMS[control.key]).toBeGreaterThanOrEqual(control.min)
      expect(DEFAULT_PARAMS[control.key]).toBeLessThanOrEqual(control.max)
    }
  })

  it('貼り付けた設定は、知っている項目の数だけを読む', () => {
    const next = parseParams(
      JSON.stringify({ muIodine: 0.4, lag: 'x', unknown: 1, size: 64, view: { lao: 10 } }),
      DEFAULT_PARAMS
    )
    expect(next?.muIodine).toBe(0.4)
    expect(next?.lag).toBe(DEFAULT_PARAMS.lag)
    expect(next?.size).toBe(DEFAULT_PARAMS.size)
    expect(next && 'unknown' in next).toBe(false)
    expect(parseParams('not json', DEFAULT_PARAMS)).toBeNull()
    expect(parseParams('3', DEFAULT_PARAMS)).toBeNull()
  })

  it('明るさを測った 2 バイトから、透過の平均に戻せる', () => {
    expect(decodeMeter(0, 0)).toBe(1)
    // −log(透過) = 12 × (high + low / 255) / 255
    expect(decodeMeter(51, 0)).toBeCloseTo(Math.exp(-2.4), 6)
    expect(decodeMeter(51, 128)).toBeLessThan(decodeMeter(51, 0))
  })
})

describe('コマの統計と中断', () => {
  it('画面を離れていた時間は、遅れにも時間にも数えない', () => {
    const stats = new FrameStats(100)
    for (let i = 0; i < 15; i++) stats.add(i * 66, 1)
    // 25 秒離れて戻る
    stats.skip(25_000)
    for (let i = 0; i < 15; i++) stats.add(15 * 66 + 25_000 + i * 66, 1)
    const summary = stats.summary()
    expect(summary.frames).toBe(30)
    expect(summary.late).toBe(0)
    expect(summary.worstMs).toBeLessThan(70)
    expect(summary.seconds).toBeLessThan(2.1)
    expect(summary.fps).toBeGreaterThan(14)
  })
})

describe('測定用の仮の木', () => {
  it('点の数は本番の見込み(約 1,200 点)に近く、値はすべて有限', () => {
    const tree = buildTestTree()
    expect(tree.points).toBeGreaterThan(700)
    expect(tree.points).toBeLessThan(1600)
    expect(tree.branches.reduce((sum, branch) => sum + branch.count, 0)).toBe(tree.points)
    expect(tree.base.every(Number.isFinite)).toBe(true)
    expect(tree.catheter.every(Number.isFinite)).toBe(true)
  })

  it('造影剤は入口部から先へ進む(同じ時刻に、近位が先に染まる)', () => {
    const tree = buildTestTree()
    const out = tree.base.slice()
    fillContrast(tree, 1.0, out)
    const lad = tree.branches[0]!
    const proximal = out[(lad.first + 5) * POINT_STRIDE + 4]!
    const distal = out[(lad.first + lad.count - 5) * POINT_STRIDE + 4]!
    expect(proximal).toBeGreaterThan(distal)
    fillContrast(tree, 0.2, out)
    expect(out[(lad.first + 5) * POINT_STRIDE + 4]).toBe(0)
  })
})
