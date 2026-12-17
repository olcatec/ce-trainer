/**
 * 測定用の仮の心臓の影(1 枚の閉じた面)。本物の解剖ではない。向きと大きさは冠動脈の木に合わせ(コアが房室間溝の点から
 * 決める。CoronaryTree.heart)、形は心膜の包み(pericardium.ts)で、冠動脈と大動脈の基部を必ず中に入れる。
 * BodyParts3D の心臓ができたら見直す。拍動は、この形の頂点と冠動脈の点に、コアの同じ式(HeartMotion)を当てて出す
 */
import { BufferAttribute, BufferGeometry, Vector3, type Mesh } from 'three'
import { createThicknessMesh } from '@/sim/shared/xray/backgroundLayer'
import type { HeartFrame } from '../core'
import { createHeartBasis, type HeartBasis, type Vec } from './heartBasis'
import {
  buildEnvelope,
  envelopeRadius,
  flattenFloor,
  type Envelope,
  type Sphere
} from './pericardium'

export interface HeartShape {
  frame: HeartFrame
  basis: HeartBasis
  envelope: Envelope
  /** 心臓の影の表面の点(offset は表面から外への距離 mm。横隔膜面の押しつぶしは入れない) */
  point(h: number, psiDeg: number, offset?: number): Vec
  /** 閉じた面のメッシュ。base は拡張末期の頂点(コアで動かすもと) */
  buildGeometry(): { geometry: BufferGeometry; base: Float32Array }
  /** 中心 center・半径 radius の球が、心臓の影の中にあるか */
  contains(center: readonly number[], radius: number): boolean
}

/** girthMm は、房室弁輪の高さでの軸から表面までの平均の距離。contain は中に入れる球(血管の点・大動脈の基部) */
export function createHeartShape(
  frame: HeartFrame,
  girthMm: number,
  contain: readonly Sphere[] = []
): HeartShape {
  const basis = createHeartBasis(frame)
  /** 房室弁輪の高さでの、軸からの距離(mm)。右室の側が広い。卵形はこれより少し小さく作り、球でふくらませる */
  const girth = (psiDeg: number) => {
    const psi = (psiDeg * Math.PI) / 180
    return girthMm * 0.92 * (1 - 0.12 * Math.cos(psi) + 0.024 * Math.cos(2 * psi))
  }
  const envelope = buildEnvelope(basis, frame.roof, girth, contain)
  const { rings, sectors, hMin, hMax } = envelope
  const point = (h: number, psiDeg: number, offset = 0): Vec =>
    basis.toWorld(h, psiDeg, envelopeRadius(envelope, h, psiDeg) + offset)
  const buildGeometry = () => {
    const vertex = (h: number, psi: number) => {
      const p = point(h, psi)
      flattenFloor(p, envelope.floorZ, h)
      return p
    }
    const positions: number[] = [...vertex(hMin, 0)]
    for (let i = 1; i < rings; i++) {
      const h = hMin + ((hMax - hMin) * i) / rings
      for (let j = 0; j < sectors; j++) positions.push(...vertex(h, (360 * j) / sectors))
    }
    positions.push(...vertex(hMax, 0))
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
  const contains = (center: readonly number[], radius: number) => {
    const { h, psi, distance } = basis.toLocal(center)
    if (h < hMin || h > hMax || center[2]! - radius < envelope.floorZ) return false
    return distance + radius <= envelopeRadius(envelope, h, psi) + 1e-3
  }
  return { frame, basis, envelope, point, buildGeometry, contains }
}

/** 拍動面の頂点とインデックスを共有する心陰影の層。 */
export function createHeartShadows(
  geometry: BufferGeometry,
  frame: HeartFrame,
  reference: number,
  airFraction: number
): Mesh[] {
  // 同じ拍動面をわずかにずらして重ね、心陰影の濃さを肺野へ緩やかにつなぐ。
  const center = new Vector3(...frame.base).lerp(new Vector3(...frame.apex), 0.5)
  return [0.93, 1, 1.06].map((scale, i) => {
    const mesh = createThicknessMesh(
      geometry,
      'soft',
      reference,
      airFraction * (i === 1 ? 0.46 : 0.27)
    )
    mesh.scale.set(scale, scale, 1 + (scale - 1) * 0.55)
    mesh.position.copy(center).sub(center.clone().multiply(mesh.scale))
    mesh.position.y += (i - 1) * 1.5
    return mesh
  })
}
