import { describe, expect, it } from 'vitest'
import { FrameStats } from '../../spike/frameStats'
import { animateTestTree, buildTestTree } from '../../spike/testTree'
import {
  aimCarmCamera,
  angleLabel,
  beamDirection,
  createCarmCamera,
  fieldAngle,
  pixelSizeAtIso,
  sourcePosition
} from '../carmCamera'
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

describe('測定用の仮の木', () => {
  it('点の数は本番の見込み(約 1,200 点)に近く、値はすべて有限', () => {
    const tree = buildTestTree()
    expect(tree.points).toBeGreaterThan(700)
    expect(tree.points).toBeLessThan(1600)
    expect(tree.branches.reduce((sum, branch) => sum + branch.count, 0)).toBe(tree.points)
    const out = new Float32Array(tree.points * POINT_STRIDE)
    animateTestTree(tree, 2.5, out)
    expect(out.every(Number.isFinite)).toBe(true)
  })

  it('造影剤は入口部から先へ進む(同じ時刻に、近位が先に染まる)', () => {
    const tree = buildTestTree()
    const out = new Float32Array(tree.points * POINT_STRIDE)
    animateTestTree(tree, 1.0, out)
    const lad = tree.branches[0]!
    const proximal = out[(lad.first + 5) * POINT_STRIDE + 4]!
    const distal = out[(lad.first + lad.count - 5) * POINT_STRIDE + 4]!
    expect(proximal).toBeGreaterThan(distal)
    animateTestTree(tree, 0.2, out)
    expect(out[(lad.first + 5) * POINT_STRIDE + 4]).toBe(0)
  })
})
