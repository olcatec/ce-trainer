/** 冠静脈洞の出口で面を切らず、右心房内の広がりまでを 1 本の流れとして描く。 */
import { MathUtils, Quaternion, Vector3 } from 'three'
import type { CoronaryVeins } from '@/sim/cath/coronaryCore'
import { POINT_STRIDE, type Branch } from '@/sim/cath/xray/vesselLayer'

interface _Path extends Branch {
  drains: number
  /** 冠静脈洞口の点。ここから心房内に広がる。 */
  outlet: number
}

export interface VenousReturn {
  points: Float32Array
  density: Float32Array
  paths: _Path[]
}

const _smooth = MathUtils.smoothstep

/** 周囲からの流入で濃淡が変わる様子を、流路に沿った緩やかな移行で近似する。 */
function _gain(f: number, lengthMm: number): number {
  const entry = _smooth(f * lengthMm, 0, 14)
  const body = 0.74 - 0.21 * _smooth(f, 0.21, 0.4) + 0.3 * _smooth(f, 0.41, 0.62)
  const dilution = 1 - 0.24 * _smooth(f, 0.66, 0.87)
  const mouth = 0.56 + 0.44 * _smooth((1 - f) * lengthMm, 0, 16)
  return entry * body * dilution * mouth
}

/** 口を出た直後は静脈の接線方向に進み、心房内の流れへ 18 mm かけて向きを変える。 */
function _turn(points: number[], outlet: number, last: number) {
  const point = (i: number) => new Vector3().fromArray(points, i * POINT_STRIDE)
  const start = point(outlet)
  const incoming = start
    .clone()
    .sub(point(outlet - 1))
    .normalize()
  const toward = point(last).sub(start).normalize()
  const rotation = new Quaternion().setFromUnitVectors(incoming, toward)
  const q = new Quaternion()
  const p = start.clone()
  let distance = 0
  for (let i = outlet + 1; i <= last; i++) {
    const next = point(i).distanceTo(start)
    q.identity().slerp(rotation, _smooth((distance + next) / 2, 0, 18))
    p.addScaledVector(incoming.clone().applyQuaternion(q), next - distance)
    p.toArray(points, i * POINT_STRIDE)
    distance = next
  }
}

/** コアの静脈と心房内の経路を接続。左優位で同じ口に戻る 2 本も各自の到達時刻を保つ。 */
export function prepareVenousReturn(veins: CoronaryVeins): VenousReturn {
  const { points, density, list } = veins
  const out: number[] = []
  const gain: number[] = []
  const paths: _Path[] = []
  const delay = (i: number) => points[i * POINT_STRIDE + 4]!
  const radius = (i: number) => points[i * POINT_STRIDE + 3]!
  const append = (i: number, r: number, ms: number, weight: number) => {
    const p = i * POINT_STRIDE
    out.push(points[p]!, points[p + 1]!, points[p + 2]!, r, ms)
    gain.push(weight)
  }
  // コアでは静脈の先頭は時刻 0、心房内の先頭には口までの所要時間が入る。
  for (const vein of list) {
    if (vein.count < 2 || delay(vein.first) !== 0) continue
    const atrium = list.find(
      b =>
        b.drains === vein.drains &&
        b.count > 1 &&
        delay(b.first) > 0 &&
        density[b.first]! > 0 &&
        delay(b.first + b.count - 1) > delay(b.first)
    )
    const first = gain.length
    const end = vein.first + vein.count - 1
    const reach = delay(end)
    if (reach <= 0) continue
    let lengthMm = 0
    for (let i = vein.first + 1; i <= end; i++) {
      const k = i * POINT_STRIDE
      lengthMm += Math.hypot(
        points[k]! - points[k - POINT_STRIDE]!,
        points[k + 1]! - points[k + 1 - POINT_STRIDE]!,
        points[k + 2]! - points[k + 2 - POINT_STRIDE]!
      )
    }
    for (let i = vein.first; i <= end; i++) {
      const f = delay(i) / reach
      const fade = atrium ? 1 : 1 - _smooth(f, 0.75, 1)
      append(i, radius(i), delay(i), density[i]! * _gain(f, lengthMm) * fade)
    }
    const outlet = gain.length - 1
    if (atrium) {
      // 口は 1 頂点だけ使う。流入径から連続して広げ、断面積と心房内の希釈に応じて減衰。
      const start = atrium.first
      const last = start + atrium.count - 1
      const inletRadius = radius(end)
      for (let i = start + 1; i <= last; i++) {
        const f = (delay(i) - delay(start)) / (delay(last) - delay(start))
        const r =
          inletRadius + (radius(last) - inletRadius) * f * (0.35 + 0.65 * _smooth(f, 0, 0.3))
        const dilution = (density[i]! / density[start]!) * (inletRadius / r) ** 2
        const weight = gain[outlet]! * dilution * (1 - _smooth(f, 0.3, 1))
        append(i, r, reach + (delay(i) - delay(start)), weight)
      }
      _turn(out, outlet, gain.length - 1)
    }
    paths.push({ first, outlet, count: gain.length - first, drains: vein.drains })
  }
  return { points: new Float32Array(out), density: new Float32Array(gain), paths }
}
