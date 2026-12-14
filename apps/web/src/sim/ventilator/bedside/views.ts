/**
 * ベッドサイドの 3D の視点(患者・機器の 2 つのカメラ)と、キャンバスの分け方。
 * PC(split)は 1 つのキャンバスを上下に分け、上 = 患者・下 = 機器をシザーで描く。スマホは 1 つの視点。
 * 押す判定は、印を画面の上に写した距離で行う(36 css px 以内でいちばん近い印)
 */
import { PerspectiveCamera, Vector2, type Object3D } from 'three'
import type { Site } from '../types'
import type { Vec3 } from './kit'

export type BedsideViewId = 'patient' | 'device'
export type BedsideLayout = 'split' | BedsideViewId

export interface Size {
  width: number
  height: number
}

/** 範囲(WebGL の座標。下から) */
export interface Viewport extends Size {
  x: number
  y: number
}

const _CAMERAS: Record<BedsideViewId, { eye: Vec3; at: Vec3; fov: number }> = {
  patient: { eye: [-0.28, 1.42, 0.3], at: [0.03, 0.86, -0.5], fov: 42 },
  device: { eye: [0.2, 1.42, 0.8], at: [0.72, 0.64, -0.48], fov: 50 }
}
/** 押せる距離(css px) */
const _PICK_PX = 36

export function makeCamera(id: BedsideViewId): PerspectiveCamera {
  const { eye, at, fov } = _CAMERAS[id]
  const camera = new PerspectiveCamera(fov, 1, 0.05, 20)
  camera.position.set(...eye)
  camera.lookAt(...at)
  return camera
}

/** 描く視点と、その範囲 */
export function viewports(layout: BedsideLayout, size: Size): Array<[BedsideViewId, Viewport]> {
  const { width, height } = size
  if (layout !== 'split') return [[layout, { x: 0, y: 0, width, height }]]
  const half = height / 2
  return [
    ['patient', { x: 0, y: half, width, height: half }],
    ['device', { x: 0, y: 0, width, height: half }]
  ]
}

/** キャンバスの上の高さ y(css px。上から)にある視点 */
export function viewAt(layout: BedsideLayout, size: Size, y: number): BedsideViewId {
  if (layout !== 'split') return layout
  return y < size.height / 2 ? 'patient' : 'device'
}

/** キャンバスの上の点(css px)に近い印。無ければ null */
export function pickSite(
  markers: Array<[Site, Object3D]>,
  cameras: Record<BedsideViewId, PerspectiveCamera>,
  layout: BedsideLayout,
  size: Size,
  x: number,
  y: number
): Site | null {
  const split = layout === 'split'
  const id = viewAt(layout, size, y)
  const top = split && id === 'device' ? size.height / 2 : 0
  const h = split ? size.height / 2 : size.height
  const point = new Vector2(x, y - top)
  let best: Site | null = null
  let bestPx = _PICK_PX
  for (const [site, mesh] of markers) {
    const p = mesh.position.clone().project(cameras[id])
    if (p.z > 1) continue
    const px = new Vector2(((p.x + 1) / 2) * size.width, ((1 - p.y) / 2) * h).distanceTo(point)
    if (px < bestPx) {
      bestPx = px
      best = site
    }
  }
  return best
}
