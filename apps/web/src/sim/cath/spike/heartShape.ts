/**
 * 測定用の仮の心臓の形(卵形の 1 枚の閉じた面)。本物の解剖ではない。向きと大きさは冠動脈の木に合わせる
 * (コアが房室間溝の点から決める。CoronaryTree.heart)。BodyParts3D の心臓ができたら消す。
 * 心尖(h = 0)から房室弁輪(h = 1)までが心室、その上(h = 1〜roof)が心房。軸のまわりの角度 psi は、
 * 0° が左室の自由壁・180° が右室の自由壁・+90° が前の室間溝・−90°(270°)が後ろの室間溝。
 * 拍動は、この形の頂点と冠動脈の点に、コアの同じ式(HeartMotion)を当てて出す
 */
import { BufferAttribute, BufferGeometry } from 'three'
import type { HeartFrame } from '../core'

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
const _RAD = Math.PI / 180

export interface HeartShape {
  frame: HeartFrame
  /** 心臓の表面の点(offset は表面から外への距離 mm) */
  point(h: number, psiDeg: number, offset?: number): Vec
  /** 閉じた面のメッシュ。base は拡張末期の頂点(コアで動かすもと) */
  buildGeometry(rings?: number, sectors?: number): { geometry: BufferGeometry; base: Float32Array }
}

/** girthMm は、房室弁輪の高さでの軸から表面までの平均の距離 */
export function createHeartShape(frame: HeartFrame, girthMm: number): HeartShape {
  const along = _sub(frame.base, frame.apex)
  const length = Math.hypot(...along)
  const axis = _unit(along)
  // コアと同じく、left を軸に直交させる
  const rawLeft: Vec = [...frame.left]
  const left = _unit(_sub(rawLeft, _scale(axis, _dot(rawLeft, axis))))
  const third = _cross(axis, left)
  /** +90° を前(−Y)の室間溝にそろえる */
  const flip = third[1] < 0 ? 1 : -1
  /** 房室弁輪の高さでの、軸からの距離(mm)。右室の側が広い */
  const girth = (psiDeg: number) => {
    const psi = psiDeg * _RAD
    return girthMm * (1 - 0.12 * Math.cos(psi) + 0.024 * Math.cos(2 * psi))
  }
  /** 高さ h の断面の、房室弁輪に対する大きさ(心室は半分の楕円体、心房はその上の低い半分の楕円体) */
  const profile = (h: number) => {
    const x = h <= 1 ? 1 - h : (h - 1) / (frame.roof - 1)
    return Math.sqrt(Math.max(0, 1 - x * x))
  }
  const point = (h: number, psiDeg: number, offset = 0): Vec => {
    const psi = psiDeg * _RAD * flip
    const r = girth(psiDeg) * profile(h) + offset
    return [0, 1, 2].map(
      i =>
        frame.apex[i]! +
        axis[i]! * h * length +
        left[i]! * r * Math.cos(psi) +
        third[i]! * r * Math.sin(psi)
    ) as Vec
  }
  const buildGeometry = (rings = 56, sectors = 72) => {
    const positions: number[] = [...point(0, 0)]
    for (let i = 1; i < rings; i++) {
      const h = (frame.roof * i) / rings
      for (let j = 0; j < sectors; j++) positions.push(...point(h, (360 * j) / sectors))
    }
    positions.push(...point(frame.roof, 0))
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
  return { frame, point, buildGeometry }
}
