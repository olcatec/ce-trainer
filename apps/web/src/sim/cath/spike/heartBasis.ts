/**
 * 心臓の軸に沿った座標(h・psi・軸からの距離)。h は心尖 0・房室弁輪 1。psi は 0° が左室の自由壁・+90° が前の室間溝。
 * 心臓の影の形(heartShape.ts)と、心膜の包み(pericardium.ts)が使う
 */
import type { HeartFrame } from '../core'

export type Vec = [number, number, number]

const _sub = (a: readonly number[], b: readonly number[]): Vec => [
  a[0]! - b[0]!,
  a[1]! - b[1]!,
  a[2]! - b[2]!
]
const _dot = (a: readonly number[], b: readonly number[]) =>
  a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!
const _scale = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k]
const _unit = (a: Vec): Vec => _scale(a, 1 / Math.hypot(...a))
const _cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
]
const _RAD = Math.PI / 180

export interface HeartBasis {
  /** 心尖から房室弁輪までの長さ(mm) */
  length: number
  /** 心臓の座標から患者の座標へ */
  toWorld(h: number, psiDeg: number, distance: number): Vec
  /** 患者の座標から心臓の座標へ(psi は 0〜360°) */
  toLocal(point: readonly number[]): { h: number; psi: number; distance: number }
}

export function createHeartBasis(frame: HeartFrame): HeartBasis {
  const along = _sub(frame.base, frame.apex)
  const length = Math.hypot(...along)
  const axis = _unit(along)
  // コアと同じく、left を軸に直交させる
  const rawLeft: Vec = [...frame.left]
  const left = _unit(_sub(rawLeft, _scale(axis, _dot(rawLeft, axis))))
  const third = _cross(axis, left)
  /** +90° を前(−Y)の室間溝にそろえる */
  const flip = third[1] < 0 ? 1 : -1
  return {
    length,
    toWorld(h, psiDeg, distance) {
      const psi = psiDeg * _RAD * flip
      return [0, 1, 2].map(
        i =>
          frame.apex[i]! +
          axis[i]! * h * length +
          left[i]! * distance * Math.cos(psi) +
          third[i]! * distance * Math.sin(psi)
      ) as Vec
    },
    toLocal(point) {
      const rel = _sub(point, frame.apex)
      const h = _dot(rel, axis) / length
      const x = _dot(rel, left)
      const y = _dot(rel, third) * flip
      const psi = (((Math.atan2(y, x) / _RAD) % 360) + 360) % 360
      return { h, psi, distance: Math.hypot(x, y) }
    }
  }
}
