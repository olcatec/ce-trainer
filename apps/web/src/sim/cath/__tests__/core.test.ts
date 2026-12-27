import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { AortaModel } from '../aortaCore'
import { cathCoreVersion, HeartMotion, loadCathCoreSync } from '../core'
import { DEFAULT_TREE } from '../coronaryCore'
import { createHeartShape } from '../spike/heartShape'
import { TEST_AORTA } from '../spike/testAorta'
import { treeFromCore } from '../spike/testTree'
import { POINT_STRIDE } from '../xray/vesselLayer'

beforeAll(() => {
  const wasm = fileURLToPath(new URL('../../../wasm/sim-cath/sim_cath_bg.wasm', import.meta.url))
  loadCathCoreSync(readFileSync(wasm))
})

/** 仮の大動脈の入口部から作った冠動脈の木と、木に合わせた心臓の形 */
function _anatomy() {
  const aorta = new AortaModel(TEST_AORTA)
  const coronary = aorta.coronaryTree(DEFAULT_TREE)
  aorta.dispose()
  const frame = coronary.heart.frame
  return {
    tree: treeFromCore(coronary),
    frame,
    shape: createHeartShape(frame, coronary.heart.girthMm)
  }
}

const _distance = (a: ArrayLike<number>, b: ArrayLike<number>, at = 0) =>
  Math.hypot(a[at]! - b[at]!, a[at + 1]! - b[at + 1]!, a[at + 2]! - b[at + 2]!)

describe('コア(WebAssembly)の拍動', () => {
  it('版が読める', () => {
    expect(cathCoreVersion()).toMatch(/^\d+\.\d+\.\d+$/)
  })

  it('拡張末期は動かず、収縮末期に房室弁輪が心尖の側へ下がる(右室の側が大きい)', () => {
    const { frame, shape } = _anatomy()
    const motion = new HeartMotion(frame, 70)
    const base = new Float32Array([...shape.point(1, 180), ...shape.point(1, 0), ...frame.apex])
    const out = new Float32Array(base.length)
    motion.displace(base, 3, 0, out)
    expect(_distance(base, out, 0)).toBeLessThan(1e-3)
    // 心拍 70 の収縮末期: 等容収縮 50 ms + 駆出 294 ms
    motion.displace(base, 3, 344, out)
    const rightSide = _distance(base, out, 0)
    const leftSide = _distance(base, out, 3)
    expect(rightSide).toBeGreaterThan(leftSide)
    expect(rightSide).toBeGreaterThan(18)
    expect(leftSide).toBeGreaterThan(10)
    // 心尖は前方へわずかに傾く。拍の境界で拡張末期の位置へ戻る。
    expect(_distance(base, out, 6)).toBeCloseTo(2.1, 3)
    expect(out[7]!).toBeLessThan(base[7]!)
    motion.displace(base, 3, motion.cycleMs, out)
    expect(_distance(base, out, 6)).toBeLessThan(1e-3)
    motion.dispose()
  })

  it('心房は、心室の収縮の直前に縮む(心室とは時相が違う)', () => {
    const motion = new HeartMotion(_anatomy().frame, 70)
    const endSystole = motion.phases(344)
    expect(endSystole[0]).toBeCloseTo(1, 3)
    expect(endSystole[1]).toBe(0)
    const beforeBeat = motion.phases(motion.cycleMs - 85)
    expect(beforeBeat[1]).toBeGreaterThan(0.9)
    expect(beforeBeat[0]).toBeLessThan(0.3)
    motion.dispose()
  })

  it('心臓の影の頂点と冠動脈の点が、同じ式で一緒に動く(拍動で血管が影から離れない)', () => {
    const { tree, frame, shape } = _anatomy()
    const motion = new HeartMotion(frame, 70)
    const heart = shape.buildGeometry()
    const points = new Float32Array(tree.base.length)
    const surface = new Float32Array(heart.base.length)
    const lad = tree.branches[0]!
    const p = (lad.first + Math.floor(lad.count / 2)) * POINT_STRIDE
    let atRest = 0
    for (const ms of [0, 200, 344, 500, 780]) {
      motion.displace(tree.base, POINT_STRIDE, ms, points)
      motion.displace(heart.base, 3, ms, surface)
      // 前下行枝の中ほどの点から、いちばん近い心臓の影の頂点までの距離は、拍動の間ほぼ変わらない
      let nearest = Infinity
      for (let i = 0; i < surface.length; i += 3) {
        const d = Math.hypot(
          points[p]! - surface[i]!,
          points[p + 1]! - surface[i + 1]!,
          points[p + 2]! - surface[i + 2]!
        )
        nearest = Math.min(nearest, d)
      }
      // 心臓の影は木に合わせた卵形なので、血管は表面にぴったりは乗らない。拍動の間に離れ方が変わらないことを見る
      if (ms === 0) atRest = nearest
      expect(Math.abs(nearest - atRest)).toBeLessThan(3)
      expect(nearest).toBeLessThan(15)
      // 半径と、入口部からの距離は、そのまま写る
      expect(points[p + 3]).toBe(tree.base[p + 3])
      expect(points[p + 4]).toBe(tree.base[p + 4])
    }
    motion.dispose()
  })

  it('安静の呼吸では、横隔膜が 15 mm 下がり、冠動脈が尾側へ動く。息止めはほぼ動かない', () => {
    const { tree, frame } = _anatomy()
    const quiet = new HeartMotion(frame, { heartRateBpm: 70, breath: 'quiet', seed: 3 })
    const still = new HeartMotion(frame, 70)
    let peak = 0
    let at = 0
    for (let ms = 0; ms < 5000; ms += 10) {
      const breath = quiet.phases(ms)[4]!
      if (breath > peak) [peak, at] = [breath, ms]
    }
    expect(peak).toBeGreaterThan(14.5)
    const a = new Float32Array(tree.base.length)
    const b = new Float32Array(tree.base.length)
    quiet.displace(tree.base, POINT_STRIDE, at, a)
    still.displace(tree.base, POINT_STRIDE, at, b)
    // 冠動脈の点の頭尾の動き: 3〜7 mm(Shechter 2004 の 4.9 mm)
    let sum = 0
    for (let p = 0; p < tree.base.length; p += POINT_STRIDE) sum += b[p + 2]! - a[p + 2]!
    const mean = sum / (tree.base.length / POINT_STRIDE)
    expect(mean).toBeGreaterThan(3)
    expect(mean).toBeLessThan(7)
    const hold = new HeartMotion(frame, { heartRateBpm: 70, breath: 'hold' })
    expect(Math.abs(hold.phases(10_000)[4]!)).toBeLessThan(2)
    for (const m of [quiet, still, hold]) m.dispose()
  })
})
