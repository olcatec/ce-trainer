import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AortaModel } from '../aortaCore'
import { DEFAULT_TREE, SEGMENT_LABELS, type CoronaryTree } from '../coronaryCore'
import { HeartMotion, loadCathCoreSync } from '../core'
import { bullseyeCells, wallColor } from '../lab/bullseye'
import { NEW_LESION } from '../lab/lesionControls'
import { TEST_AORTA } from '../spike/testAorta'
import { wallGrade, type WallSpec } from '../wallSpec'
import { POINT_STRIDE } from '../xray/vesselLayer'

let aorta: AortaModel

beforeAll(() => {
  const wasm = fileURLToPath(new URL('../../../wasm/sim-cath/sim_cath_bg.wasm', import.meta.url))
  loadCathCoreSync(readFileSync(wasm))
  aorta = new AortaModel(TEST_AORTA)
})
afterAll(() => aorta.dispose())

const occlusion = {
  ...NEW_LESION,
  segment: '6',
  kind: 'acute_occlusion' as const,
  severity_pct: 100
}

/** #8(前下行枝の遠位)の点の、R 波から 300 ms までの動きの平均(mm) */
function distalSwing(tree: CoronaryTree, withWall: boolean): number {
  const motion = new HeartMotion(tree.heart.frame, 70)
  if (withWall) motion.setWall(tree.wall.map)
  const code = SEGMENT_LABELS.indexOf('8')
  const base: number[] = []
  for (let i = 0; i < tree.segments.length; i++) {
    if (tree.segments[i] === code)
      base.push(...tree.points.subarray(i * POINT_STRIDE, i * POINT_STRIDE + 3))
  }
  const from = new Float32Array(base)
  const [a, b] = [new Float32Array(from.length), new Float32Array(from.length)]
  motion.displace(from, 3, 0, a)
  motion.displace(from, 3, 300, b)
  motion.dispose()
  let sum = 0
  for (let i = 0; i < from.length; i += 3)
    sum += Math.hypot(b[i]! - a[i]!, b[i + 1]! - a[i + 1]!, b[i + 2]! - a[i + 2]!)
  return sum / (from.length / 3)
}

describe('左室の壁運動', () => {
  it('病変が無ければ、どの区域も正常', () => {
    const tree = aorta.coronaryTree({ ...DEFAULT_TREE, lesions: [] })
    expect(tree.wall.segments).toHaveLength(17)
    for (const m of tree.wall.segments) expect(Math.abs(m - 1)).toBeLessThan(0.02)
  })

  it('近位の前下行枝の急性閉塞で、前壁が止まり、上の冠動脈の動きが小さくなる', () => {
    const tree = aorta.coronaryTree({ ...DEFAULT_TREE, lesions: [occlusion] })
    // 中部 前壁(7)・心尖(17)は無収縮から奇異性、下壁(10)は遠隔の過収縮
    expect(tree.wall.segments[6]).toBeLessThan(0.3)
    expect(tree.wall.segments[16]).toBeLessThan(0.3)
    expect(tree.wall.segments[9]).toBeGreaterThan(1.08)
    expect(distalSwing(tree, true)).toBeLessThan(0.4 * distalSwing(tree, false))
  })

  it('梗塞と区域の上書きを木の指定と一緒に渡せる(コアの木の指定には入れない)', () => {
    const wall: WallSpec = {
      infarcts: [{ segment: '1', position_pct: 20, transmural_pct: 90, phase: 'chronic' }],
      overrides: [{ lv_segment: 16, motion: 'dyskinesis' }]
    }
    const tree = aorta.coronaryTree({ ...DEFAULT_TREE, lesions: [], wall })
    expect(tree.wall.segments[9]).toBeLessThan(0.3)
    expect(tree.wall.segments[15]).toBeLessThan(0)
  })

  it('ブルズアイは 17 区域で、色と段階の言葉は倍率で変わる', () => {
    const cells = bullseyeCells()
    expect(cells.map(c => c.segment).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 17 }, (_, i) => i + 1)
    )
    expect(wallColor(1)).toBe('#e2e8f0')
    expect(wallColor(0)).not.toBe(wallColor(1))
    expect(wallGrade(1)).toBe('正常')
    expect(wallGrade(0)).toBe('無収縮')
    expect(wallGrade(-0.3)).toBe('奇異性収縮')
    expect(wallGrade(1.2)).toBe('過収縮')
  })
})
