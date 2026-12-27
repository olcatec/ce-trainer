import { contourDepth, contourMask, type Contour } from '@/sim/cleaning/contour'
import { detailMap, relief, type Control } from '@/sim/cleaning/details'
import type { Material } from '@/sim/cleaning/soil'
import type { MessageKey } from '@/i18n'

const _sides = ['front', 'right', 'back', 'left'] as const
export const FACES = [..._sides, 'top'] as const
export const ALL_FACES = (1 << FACES.length) - 1
export type Face = (typeof FACES)[number]
export const FACE_LABELS: Record<Face, MessageKey> = {
  front: '正面',
  right: '右側面',
  back: '背面',
  left: '左側面',
  top: '上面'
}

// 機器の正面を +Z、右側を +X とする。各面の真正面から見た右が +x、上が +y、手前が +z。
export const NORMALS: Record<Face, readonly [number, number]> = {
  front: [0, 1],
  right: [1, 0],
  back: [0, -1],
  left: [-1, 0],
  top: [0, 0]
}

export function faceAngle(face: Face) {
  return face === 'top' ? 0 : (-_sides.indexOf(face) * Math.PI) / 2
}

export function facing(angle: number, pitch = 0): Face {
  if (pitch > Math.PI / 4) return 'top'
  const step = Math.round(-angle / (Math.PI / 2))
  return _sides[((step % 4) + 4) % 4]!
}

export function modelPoint(face: Face, x: number, y: number, z: number): [number, number, number] {
  if (face === 'top') return [x, z, -y]
  const [nx, nz] = NORMALS[face]
  return [x * nz + z * nx, y, z * nz - x * nx]
}

/** 各面の表示座標（GLBの座標を1000倍）。除外矩形は左・下・右・上。 */
export interface Panel {
  face: Face
  x: number
  y: number
  z: number
  width: number
  height: number
  label: MessageKey
  material?: Material
  exclude?: readonly [number, number, number, number][]
  depth?: number
  contour?: Contour
  controls?: readonly Control[]
  /** 支柱の縦軸から測る半径。x方向を円周の弧長に展開する。 */
  postRadius?: number
  /** 上面の円筒形区画の半径と、真上から手前を正に測った中央角（rad）。 */
  radius?: number
  angle?: number
  underside?: 'front' | 'back'
}

export function arcAngle(p: Panel, y: number) {
  return p.radius ? (p.angle ?? 0) - (y - p.y) / p.radius : 0
}
/** 機器に固定した座標での外向き法線。 */
export function panelNormal(p: Panel, y: number, x = p.x): [number, number, number] {
  if (p.face === 'top') {
    const a = arcAngle(p, y)
    return [0, Math.cos(a), Math.sin(a)]
  }
  const [nx, nz] = NORMALS[p.face]
  if (p.postRadius) {
    const a = (x - p.x) / p.postRadius
    return [nz * Math.sin(a), 0, nz * Math.cos(a)]
  }
  return [nx, 0, nz]
}
export function panelPoint(p: Panel, x: number, y: number, lift = 0): [number, number, number] {
  if (p.contour)
    return modelPoint(p.face, x, y, p.z + lift + (contourDepth(p, p.contour, x, y) ?? 0))
  if (p.postRadius) {
    const a = (x - p.x) / p.postRadius,
      r = p.postRadius + lift
    return modelPoint(p.face, p.x + r * Math.sin(a), y, p.z + r * Math.cos(a))
  }
  if (!p.radius) return modelPoint(p.face, x, y, p.z + lift + relief(p, x, y))
  const angle = arcAngle(p, y),
    radius = p.radius + lift
  return [x, p.z + radius * Math.cos(angle), -p.y + radius * Math.sin(angle)]
}
export const GRID = 112
/** 細長い外装は端の接触を拾う余白だけを両側2セルずつ足す。 */
export function narrowEdge(p: Panel) {
  return Math.min(p.width, p.height) * 4 <= Math.max(p.width, p.height) ? 2 : 0
}
/** 四隅と付属品などを除いた格子。縁の6セルを重点箇所とする。 */
export function panelMask(panel: Panel) {
  if (panel.contour) return contourMask(panel.contour)
  // 小さな支柱はグリップ並みの密度で展開し、広い面と同じ重みにならないようにする。
  const scale = GRID / Math.max(panel.width, panel.height, panel.postRadius ? 96 : 0)
  const width = Math.round(panel.width * scale)
  const height = Math.round(panel.height * scale)
  const cells = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = Math.min(x, width - x - 1),
        dy = Math.min(y, height - y - 1)
      if (panel.postRadius ? dx * dx + dy * dy < 5 : dx + dy < 3) continue
      if (panel.exclude) {
        // セル中心を矩形の端と整数で比較する。
        const u = (2 * x + 1 - width) * panel.width
        const v = (2 * y + 1 - height) * panel.height
        if (
          panel.exclude.some(
            ([l, b, r, t]) =>
              u >= (l - panel.x) * 2 * width &&
              u <= (r - panel.x) * 2 * width &&
              v >= (b - panel.y) * 2 * height &&
              v <= (t - panel.y) * 2 * height
          )
        )
          continue
      }
      cells[y * width + x] = Math.min(dx, dy) < 6 ? 2 : 1
    }
  }
  return { width, height, cells, fine: detailMap(panel, width, height, cells) }
}
