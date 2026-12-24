/**
 * 心筋の染まり(blush)。冠動脈が染まった後、その冠動脈の灌流域の心筋が、すりガラスのように淡く染まって消えていく。
 * 心筋の中の造影剤の濃さ = 入口の濃さ(inlet)を、心筋にとどまる時間の分布(静脈相と同じガンマ分布の生存関数)で
 * ならしたもの(入口が一定なら、同じ濃さに落ち着く)。それを、点に届くまでの時間だけ遅らせて読む(fillContrast と同じ)。
 * 形は、造影した側の太めの枝(小枝を除く)に沿った、最大半径 BLUSH.radiusMm で外へ薄れる領域(その枝の下の心筋にあたる)。
 * 濃さ BLUSH.level は、心筋の中の血液の割合(数 %)からの仮の値(調整の画面で確かめる。監修の前)
 */
import type { Scene } from 'three'
import type { VesselName } from '../aortaCore'
import { POINT_STRIDE, VesselLayer } from '../xray/vesselLayer'
import { fillContrast, type TestTree } from './testTree'
import { MYOCARDIAL_SPREAD_MS, MYOCARDIAL_TRANSIT_MS } from './veinLayer'

export const BLUSH = {
  /** 枝のまわりの、染まる心筋の厚み(半径 mm) */
  radiusMm: 9,
  /** 心筋の中の造影剤の濃さ(動脈の中の濃さに対する割合) */
  level: 0.025,
  /** 染まる枝の、いちばん細い起始の半径(mm。小枝は除く) */
  minRadiusMm: 0.6
}

/** 入口の濃さ inlet(stepMs ごと)を、心筋にとどまる時間の分布でならした、心筋の中の濃さ */
export function tissueCurve(inlet: Float32Array, stepMs: number): Float32Array {
  const shape = (MYOCARDIAL_TRANSIT_MS / MYOCARDIAL_SPREAD_MS) ** 2
  const theta = MYOCARDIAL_TRANSIT_MS / shape
  const length = Math.ceil((MYOCARDIAL_TRANSIT_MS + 5 * MYOCARDIAL_SPREAD_MS) / stepMs)
  const pdf = new Float64Array(length)
  let total = 0
  for (let k = 1; k < length; k++) {
    const t = k * stepMs
    pdf[k] = Math.exp((shape - 1) * Math.log(t / theta) - t / theta)
    total += pdf[k]!
  }
  // まだ心筋に残っている割合(生存関数)。和で割って、入口が一定のときに同じ濃さに落ち着くようにする
  const stay = new Float64Array(length)
  let left = total
  let sum = 0
  for (let k = 0; k < length; k++) {
    left -= pdf[k]!
    stay[k] = Math.max(0, left / total)
    sum += stay[k]!
  }
  const out = new Float32Array(inlet.length)
  for (let i = 0; i < inlet.length; i++) {
    let value = 0
    for (let k = 0; k < length && k <= i; k++) value += inlet[i - k]! * stay[k]!
    out[i] = value / sum
  }
  return out
}

export interface BlushLayer {
  /** points は拍動で動かした後の木の点。造影した側 vessel の心筋に、時刻 seconds の濃さを入れる */
  update(
    points: Float32Array,
    vessel: VesselName,
    tissue: Float32Array,
    flowTime: Float32Array,
    seconds: number
  ): void
  dispose(): void
}

export function createBlushLayer(
  scene: Scene,
  tree: TestTree,
  cine: Pick<TestTree, 'density' | 'cross'>
): BlushLayer {
  // 表示用の小枝を除く元の木に、順行性・側副血行の両方で末端の減衰を反映する。
  const perfusion = {
    ...tree,
    density: cine.density.subarray(0, tree.points),
    cross: cine.cross.subarray(0, 2 * tree.points)
  }
  const branches = tree.branches.filter(
    b => tree.base[b.first * POINT_STRIDE + 3]! >= BLUSH.minRadiusMm
  )
  const layer = new VesselLayer(branches, 'iodine', 'blush')
  scene.add(layer.mesh)
  // 入口付近の太い幹から末梢に向かって灌流域の染まりを広げる。
  const extent = Float32Array.from(
    tree.density,
    (_, i) => 1 - Math.exp(-tree.base[i * POINT_STRIDE + 4]! / 350)
  )
  const blush = new Float32Array(tree.base.length)
  return {
    update(points, vessel, tissue, flowTime, seconds) {
      blush.set(points)
      fillContrast(perfusion, vessel, tissue, flowTime, seconds, blush)
      for (let i = 0; i < tree.points; i++) {
        blush[i * POINT_STRIDE + 3] = BLUSH.radiusMm * (0.6 + 0.4 * extent[i]!)
        blush[i * POINT_STRIDE + 4]! *= BLUSH.level * (0.4 + 0.6 * extent[i]!)
      }
      layer.update(blush)
    },
    dispose() {
      scene.remove(layer.mesh)
      layer.dispose()
    }
  }
}
