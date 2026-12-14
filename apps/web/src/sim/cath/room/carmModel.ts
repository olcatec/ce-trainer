/**
 * 床置きの C アーム(頭側に置いた形)の 3D の模型。寸法は線源–アイソセンター 780 mm・線源–検出器 1150 mm に合わせ、
 * 形は複数のメーカーの床置きの装置に共通する作り(床の台・L 字の腕・C の支え・C・管球・平面検出器)を単純にしたもの。
 * 座標は three(m・+Y 上・+X 患者の左・+Z 頭側)。アイソセンターは ISO。
 * LAO/RAO は C 全体を体の軸(Z)のまわりに回し(プロペラ)、CRA/CAU は C を支えの中で滑らせる(オービタル)
 */
import {
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Shape,
  Vector3,
  type BufferGeometry,
  type Material
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import type { CarmAngles } from '@/sim/shared/xray/carmCamera'

export const ISO = new Vector3(0, 1.07, 0)
/** 線源とアイソセンター・アイソセンターと検出器の距離(m) */
export const SOURCE_TO_ISO = 0.78
export const ISO_TO_DETECTOR = 0.37
/** C の半径(中心線)・太さ・幅(m) */
const C_RADIUS = 0.92
const C_THICK = 0.12
const C_WIDTH = 0.16
/** 検出器の箱の一辺と厚さ・有効の面の一辺(m)。心臓用の平面検出器はおよそ 20 cm 角 */
export const DETECTOR_SIZE = 0.34
const DETECTOR_THICK = 0.11
export const DETECTOR_ACTIVE = 0.2
/** 昇降の柱(と C の上の端)の位置。検出器の頭側の縁の上 */
const DETECTOR_MOUNT_Z = 0.13
/** C の上の端の角度(昇降の柱の上で終わる) */
const C_TOP = Math.acos(DETECTOR_MOUNT_Z / C_RADIUS)

const _RAD = Math.PI / 180

export interface CarmModel {
  root: Group
  /** 角度に合わせて C を回す */
  setAngles(angles: CarmAngles): void
  /** 線源の焦点と、検出器の面の中心(ワールド座標) */
  beam(): { source: Vector3; detector: Vector3; up: Vector3 }
  dispose(): void
}

export function createCarmModel(): CarmModel {
  const shell = new MeshStandardMaterial({ color: 0xe9ecef, roughness: 0.45, metalness: 0.05 })
  const accent = new MeshStandardMaterial({ color: 0x9aa5b1, roughness: 0.5, metalness: 0.2 })
  const glass = new MeshStandardMaterial({ color: 0x31475e, roughness: 0.15, metalness: 0.3 })
  const geometries: BufferGeometry[] = []
  const part = (geometry: BufferGeometry, material: Material, at: [number, number, number]) => {
    geometries.push(geometry)
    const mesh = new Mesh(geometry, material)
    mesh.position.set(...at)
    mesh.castShadow = true
    mesh.receiveShadow = true
    return mesh
  }
  const box = (w: number, h: number, d: number, r = 0.02) => new RoundedBoxGeometry(w, h, d, 3, r)

  const root = new Group()
  // 床の台と柱、アイソセンターの高さまでの腕(頭側の床)
  const baseZ = C_RADIUS + 0.75
  root.add(part(box(0.7, 0.12, 0.95, 0.04), shell, [0, 0.06, baseZ]))
  root.add(part(box(0.42, 0.06, 0.6, 0.02), accent, [0, 0.13, baseZ]))
  root.add(part(box(0.34, ISO.y - 0.05, 0.4, 0.05), shell, [0, (ISO.y + 0.1) / 2, baseZ + 0.1]))
  root.add(part(box(0.3, 0.3, 0.62, 0.06), shell, [0, ISO.y, C_RADIUS + 0.42]))
  // プロペラの軸受け(体の軸の向きの円柱)
  const bearing = part(new CylinderGeometry(0.15, 0.15, 0.12, 40), accent, [
    0,
    ISO.y,
    C_RADIUS + 0.17
  ])
  bearing.rotation.x = Math.PI / 2
  root.add(bearing)

  const propeller = new Group()
  propeller.position.copy(ISO)
  root.add(propeller)
  // C を滑らせる支え(C の背中を抱える)
  propeller.add(part(box(0.3, 0.42, 0.16, 0.04), shell, [0, 0, C_RADIUS + 0.05]))

  const orbit = new Group()
  propeller.add(orbit)
  orbit.add(_arc(part, shell))
  orbit.add(_arcRail(part, accent))
  // 管球(下の端)と絞り
  const tube = part(new CylinderGeometry(0.13, 0.13, 0.3, 40), shell, [0, -0.86, 0])
  tube.rotation.x = Math.PI / 2
  orbit.add(tube)
  orbit.add(part(box(0.2, 0.12, 0.2, 0.02), accent, [0, -SOURCE_TO_ISO + 0.05, 0]))
  orbit.add(part(box(0.12, 0.2, 0.14, 0.02), shell, [0, -0.86, 0.22]))
  // 平面検出器(心臓用は小さい: 有効の面が約 20 cm 角・箱は約 34 cm 角)。C の上の端から昇降の柱でつるす
  const top = ISO_TO_DETECTOR + DETECTOR_THICK
  orbit.add(part(box(0.16, 0.1, 0.14, 0.03), shell, [0, C_RADIUS - 0.03, DETECTOR_MOUNT_Z]))
  orbit.add(
    part(box(0.1, C_RADIUS - 0.06 - top, 0.08, 0.025), accent, [
      0,
      (C_RADIUS - 0.06 + top) / 2,
      DETECTOR_MOUNT_Z
    ])
  )
  orbit.add(
    part(box(DETECTOR_SIZE, DETECTOR_THICK, DETECTOR_SIZE, 0.04), shell, [
      0,
      ISO_TO_DETECTOR + DETECTOR_THICK / 2,
      0
    ])
  )
  // 患者の側の面(有効の面の窓)
  orbit.add(
    part(box(DETECTOR_ACTIVE + 0.03, 0.008, DETECTOR_ACTIVE + 0.03, 0.003), glass, [
      0,
      ISO_TO_DETECTOR - 0.002,
      0
    ])
  )
  const dispose = () => {
    for (const geometry of geometries) geometry.dispose()
    for (const material of [shell, accent, glass]) material.dispose()
  }
  return {
    root,
    setAngles(angles) {
      // 検出器の向き(0,1,0)を、プロペラ(Z のまわり)→ オービタル(X のまわり)で回すと、
      // carmCamera の beamDirection を three の座標に直したものと同じになる
      propeller.rotation.z = -angles.lao * _RAD
      orbit.rotation.x = angles.cranial * _RAD
    },
    beam() {
      root.updateMatrixWorld(true)
      return {
        source: orbit.localToWorld(new Vector3(0, -SOURCE_TO_ISO, 0)),
        detector: orbit.localToWorld(new Vector3(0, ISO_TO_DETECTOR, 0)),
        up: new Vector3(0, 0, 1).transformDirection(orbit.matrixWorld)
      }
    },
    dispose
  }
}

type Part = (geometry: BufferGeometry, material: Material, at: [number, number, number]) => Mesh

/** C の本体: 頭側を回る半円の、角を落とした四角い断面の弧(Y–Z の面) */
function _arc(part: Part, material: Material): Mesh {
  const inner = C_RADIUS - C_THICK / 2
  const outer = C_RADIUS + C_THICK / 2
  const from = -Math.PI / 2 - 0.05
  const to = C_TOP
  const shape = new Shape()
  shape.absarc(0, 0, outer, from, to, false)
  shape.absarc(0, 0, inner, to, from, true)
  const geometry = new ExtrudeGeometry(shape, {
    depth: C_WIDTH - 0.04,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.02,
    bevelSegments: 4,
    curveSegments: 96
  })
  // 形の面(x, y)を(Z, Y)へ、押し出しの向きを X へ
  geometry.rotateY(-Math.PI / 2)
  geometry.translate((C_WIDTH - 0.04) / 2, 0, 0)
  return part(geometry, material, [0, 0, 0])
}

/** C の外側のレール(色の違う帯) */
function _arcRail(part: Part, material: Material): Mesh {
  const shape = new Shape()
  const outer = C_RADIUS + C_THICK / 2 + 0.012
  const from = -Math.PI / 2 + 0.1
  const to = C_TOP - 0.1
  shape.absarc(0, 0, outer, from, to, false)
  shape.absarc(0, 0, outer - 0.016, to, from, true)
  const geometry = new ExtrudeGeometry(shape, {
    depth: 0.06,
    bevelEnabled: false,
    curveSegments: 96
  })
  geometry.rotateY(-Math.PI / 2)
  geometry.translate(0.03, 0, 0)
  return part(geometry, material, [0, 0, 0])
}
