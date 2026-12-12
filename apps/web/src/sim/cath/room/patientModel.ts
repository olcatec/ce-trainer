/**
 * 寝台と、覆布をかけて仰向けに寝た患者の 3D の模型(頭は +Z の側・心臓がアイソセンターに来る高さ)。
 * 覆布は体(胴・腕・骨盤・脚・足)の高さの面に、寝台の縁から垂れる部分を足した 1 枚の面で作る
 */
import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
  type Material
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { ISO } from './carmModel'

/** 寝台の天板の上面の高さ(心臓は天板から約 13 cm 上) */
export const TABLE_TOP = ISO.y - 0.13
const TABLE_HALF_WIDTH = 0.26
const TABLE_HEAD = 0.78
const TABLE_FOOT = -1.95
const DRAPE_DROP = 0.34

/** 体の部分(楕円の断面を Z に沿って伸ばしたもの): 中心 x・幅の半分・高さ・Z の範囲 */
const _PARTS = [
  { x: 0, w: 0.19, h: 0.21, z0: -0.38, z1: 0.24 },
  { x: -0.235, w: 0.055, h: 0.11, z0: -0.42, z1: 0.2 },
  { x: 0.235, w: 0.055, h: 0.11, z0: -0.42, z1: 0.2 },
  { x: 0, w: 0.18, h: 0.17, z0: -0.62, z1: -0.3 },
  { x: -0.1, w: 0.085, h: 0.13, z0: -1.42, z1: -0.5 },
  { x: 0.1, w: 0.085, h: 0.13, z0: -1.42, z1: -0.5 },
  { x: -0.1, w: 0.05, h: 0.2, z0: -1.5, z1: -1.38 },
  { x: 0.1, w: 0.05, h: 0.2, z0: -1.5, z1: -1.38 }
]

const _smooth = (edge0: number, edge1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/** 天板からの、体(と覆布)の高さ(m) */
export function bodyHeight(x: number, z: number): number {
  let height = 0
  for (const part of _PARTS) {
    const across = 1 - ((x - part.x) / part.w) ** 2
    if (across <= 0) continue
    const along =
      _smooth(part.z0 - 0.06, part.z0 + 0.06, z) * (1 - _smooth(part.z1 - 0.06, part.z1 + 0.06, z))
    height = Math.max(height, part.h * Math.sqrt(across) * along)
  }
  return height
}

/** 覆布の面: 横の向き(u)は、左の垂れ → 天板の上 → 右の垂れ。縦の向きは Z */
function _drapeGeometry(): BufferGeometry {
  const columns = 72
  const rows = 140
  const z0 = TABLE_FOOT + 0.05
  const z1 = 0.3
  const positions: number[] = []
  const indices: number[] = []
  const across = TABLE_HALF_WIDTH + 0.03
  // u: 0〜1 のうち、両端の DROP_SHARE が垂れの部分
  const DROP_SHARE = 0.18
  for (let j = 0; j <= rows; j++) {
    const z = z0 + ((z1 - z0) * j) / rows
    for (let i = 0; i <= columns; i++) {
      const u = i / columns
      let x: number
      let y: number
      if (u < DROP_SHARE || u > 1 - DROP_SHARE) {
        const side = u < DROP_SHARE ? -1 : 1
        const depth = (u < DROP_SHARE ? DROP_SHARE - u : u - (1 - DROP_SHARE)) / DROP_SHARE
        x = side * (across + 0.015 * Math.sin(depth * Math.PI))
        y = TABLE_TOP + 0.02 - depth * DRAPE_DROP
      } else {
        x = -across + (2 * across * (u - DROP_SHARE)) / (1 - 2 * DROP_SHARE)
        // 縁に向かって天板へなだらかに下ろす(布の張り)
        const edge = 1 - _smooth(across - 0.06, across, Math.abs(x))
        y =
          TABLE_TOP + 0.02 + (bodyHeight(x, z) + 0.012) * (0.25 + 0.75 * edge) * (edge > 0 ? 1 : 0)
      }
      // 布のしわ(ゆるい波)
      y += 0.004 * Math.sin(z * 23 + x * 9) * Math.sin(x * 17)
      positions.push(x, y, z)
    }
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < columns; i++) {
      const a = j * (columns + 1) + i
      const b = a + columns + 1
      indices.push(a, a + 1, b, a + 1, b + 1, b)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

export function createPatientModel(): { root: Group; dispose(): void } {
  const materials = {
    table: new MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.4, metalness: 0.2 }),
    pedestal: new MeshStandardMaterial({ color: 0xdfe3e7, roughness: 0.5, metalness: 0.05 }),
    drape: new MeshStandardMaterial({ color: 0x3f8f9a, roughness: 0.9, side: DoubleSide }),
    skin: new MeshStandardMaterial({ color: 0xd9a98c, roughness: 0.7 }),
    cap: new MeshStandardMaterial({ color: 0x8fb7c9, roughness: 0.9 }),
    pillow: new MeshStandardMaterial({ color: 0xf1f3f5, roughness: 0.95 })
  }
  const geometries: BufferGeometry[] = []
  const root = new Group()
  const add = (geometry: BufferGeometry, material: Material, at: [number, number, number]) => {
    geometries.push(geometry)
    const mesh = new Mesh(geometry, material)
    mesh.position.set(...at)
    mesh.castShadow = true
    mesh.receiveShadow = true
    root.add(mesh)
    return mesh
  }
  const length = TABLE_HEAD - TABLE_FOOT
  // 天板(炭素繊維の黒)と、足側の支柱
  add(new RoundedBoxGeometry(TABLE_HALF_WIDTH * 2, 0.05, length, 3, 0.02), materials.table, [
    0,
    TABLE_TOP - 0.025,
    (TABLE_HEAD + TABLE_FOOT) / 2
  ])
  add(new RoundedBoxGeometry(0.5, 0.12, 0.9, 3, 0.03), materials.pedestal, [
    0,
    TABLE_TOP - 0.11,
    -1.35
  ])
  add(new RoundedBoxGeometry(0.36, TABLE_TOP - 0.17, 0.5, 3, 0.04), materials.pedestal, [
    0,
    (TABLE_TOP - 0.17) / 2,
    -1.35
  ])
  add(new RoundedBoxGeometry(0.7, 0.08, 1.0, 3, 0.03), materials.pedestal, [0, 0.04, -1.35])
  // 覆布・枕・頭(手術用の帽子)
  add(_drapeGeometry(), materials.drape, [0, 0, 0])
  add(new RoundedBoxGeometry(0.36, 0.07, 0.3, 4, 0.03), materials.pillow, [
    0,
    TABLE_TOP + 0.035,
    0.5
  ])
  const head = add(new SphereGeometry(0.095, 40, 28), materials.skin, [0, TABLE_TOP + 0.15, 0.46])
  head.scale.set(1, 1.05, 1.15)
  const cap = add(
    new SphereGeometry(0.1, 40, 20, 0, Math.PI * 2, 0, Math.PI * 0.55),
    materials.cap,
    [0, TABLE_TOP + 0.15, 0.47]
  )
  cap.rotation.x = Math.PI / 2 + 0.5
  cap.scale.set(1, 1.05, 1.15)
  add(new SphereGeometry(0.06, 24, 16), materials.skin, [0, TABLE_TOP + 0.1, 0.34]).scale.set(
    1,
    0.9,
    1
  )
  return {
    root,
    dispose() {
      for (const geometry of geometries) geometry.dispose()
      for (const material of Object.values(materials)) material.dispose()
    }
  }
}
