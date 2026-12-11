/**
 * 測定用の仮の心臓の形(卵形の 1 枚の閉じた面)。本物の解剖ではない。BodyParts3D の心臓(tools/cath-anatomy)ができたら消す。
 * 心尖(h = 0)から房室弁輪(h = 1)までが心室、その上(h = 1〜1.6)が心房。軸のまわりの角度 psi は、
 * 0° が左室の自由壁・180° が右室の自由壁・+90° が前の室間溝・−90°(270°)が後ろの室間溝。
 * 拍動は、この形の頂点と冠動脈の点に、コアの同じ式(HeartMotion)を当てて出す
 */
import { BufferAttribute, BufferGeometry } from 'three'
import type { HeartFrame } from '../core'

/** 患者の座標(mm・+X 左・+Y 背中側・+Z 頭側)。軸は、右・背中・頭の側(心基部)から左・前・足の側(心尖)へ */
export const HEART_FRAME: HeartFrame = {
  apex: [48, -42, -42],
  base: [-8, 8, 8],
  left: [0.5, 0.8, 0],
  roof: 1.6
}

type Vec = [number, number, number]
const _sub = (a: readonly number[], b: readonly number[]): Vec => [
  a[0]! - b[0]!,
  a[1]! - b[1]!,
  a[2]! - b[2]!
]
const _dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const _scale = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k]
const _unit = (a: Vec): Vec => _scale(a, 1 / Math.hypot(...a))
const _cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
]

const _along = _sub(HEART_FRAME.base, HEART_FRAME.apex)
const _LENGTH = Math.hypot(..._along)
const _AXIS = _unit(_along)
// コアと同じく、left を軸に直交させる
const _rawLeft: Vec = [...HEART_FRAME.left]
const _LEFT = _unit(_sub(_rawLeft, _scale(_AXIS, _dot(_rawLeft, _AXIS))))
const _THIRD = _cross(_AXIS, _LEFT)
/** +90° を前(−Y)の室間溝にそろえる */
const _FLIP = _THIRD[1] < 0 ? 1 : -1
const _RAD = Math.PI / 180

/** 房室弁輪の高さでの、軸からの距離(mm)。右室の側が広い */
function _girth(psiDeg: number): number {
  const psi = psiDeg * _RAD
  return 42 - 5 * Math.cos(psi) + Math.cos(2 * psi)
}

/** 高さ h の断面の、房室弁輪に対する大きさ(心室は半分の楕円体、心房はその上の低い半分の楕円体) */
function _profile(h: number): number {
  const x = h <= 1 ? 1 - h : (h - 1) / (HEART_FRAME.roof - 1)
  return Math.sqrt(Math.max(0, 1 - x * x))
}

/** 心臓の表面の点(offset は表面から外への距離 mm) */
export function heartPoint(h: number, psiDeg: number, offset = 0): Vec {
  const psi = psiDeg * _RAD * _FLIP
  const r = _girth(psiDeg) * _profile(h) + offset
  const along = h * _LENGTH
  return [0, 1, 2].map(
    i =>
      HEART_FRAME.apex[i]! +
      _AXIS[i]! * along +
      _LEFT[i]! * r * Math.cos(psi) +
      _THIRD[i]! * r * Math.sin(psi)
  ) as Vec
}

/** 閉じた面のメッシュ。base は拡張末期の頂点(コアで動かすもと) */
export function buildHeartGeometry(
  rings = 56,
  sectors = 72
): { geometry: BufferGeometry; base: Float32Array } {
  const positions: number[] = [...heartPoint(0, 0)]
  for (let i = 1; i < rings; i++) {
    const h = (HEART_FRAME.roof * i) / rings
    for (let j = 0; j < sectors; j++) positions.push(...heartPoint(h, (360 * j) / sectors))
  }
  positions.push(...heartPoint(HEART_FRAME.roof, 0))
  const top = positions.length / 3 - 1
  const at = (i: number, j: number) => 1 + (i - 1) * sectors + (j % sectors)
  const index: number[] = []
  for (let j = 0; j < sectors; j++) {
    index.push(0, at(1, j), at(1, j + 1))
    index.push(top, at(rings - 1, j + 1), at(rings - 1, j))
    for (let i = 1; i < rings - 1; i++) {
      index.push(at(i, j), at(i + 1, j), at(i + 1, j + 1))
      index.push(at(i, j), at(i + 1, j + 1), at(i, j + 1))
    }
  }
  const base = new Float32Array(positions)
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(base.slice(), 3))
  geometry.setIndex(index)
  return { geometry, base }
}
