import { canReachPost } from '@/sim/cleaning/posts'
import { Vector3, type OrthographicCamera, type Group } from 'three'
import type { Mark } from '@/sim/cleaning/assist'
import { faceAngle, panelNormal, panelPoint } from '@/sim/cleaning/faces'
import { canReachGrip, gripAim } from '@/sim/cleaning/grip'

export type Direction = 'left' | 'right' | 'up' | 'down' | 'target' | 'zoom'

/** 矢印は機器を動かす向き。裏側へは近い方から回転し、必要なら上下にも傾ける。 */
export function direction(mark: Mark, yaw: number, pitch: number): Direction {
  const p = mark.panel
  const y = gripAim(p, mark.y)
  const [nx, ny, nz] = panelNormal(p, y, mark.x)
  const across = Math.cos(yaw) * nz - Math.sin(yaw) * nx
  const facing = across * Math.cos(pitch) + Math.sin(pitch) * ny
  const eyeZ = Math.cos(yaw) * Math.cos(pitch)
  const reachable = canReachPost(p, eyeZ) && (!p.underside || canReachGrip(Math.sin(pitch), eyeZ))
  if (facing > 0.28 && reachable) return 'target'
  if (p.face === 'top' && !p.underside) return pitch < Math.PI / 2 - 0.04 ? 'down' : 'zoom'
  if (pitch > 0.85) return 'up'
  const delta = faceAngle(p.underside ?? p.face) - yaw
  const angle = Math.atan2(Math.sin(delta), Math.cos(delta))
  if (Math.abs(angle) > 0.32) return angle > 0 ? 'right' : 'left'
  return pitch > 0 ? 'up' : 'down'
}

export function guideFor(
  mark: Mark | undefined,
  pivot: Group,
  local: Group,
  camera: OrthographicCamera
) {
  if (!mark) return
  const turn = direction(mark, pivot.rotation.y, pivot.rotation.x)
  if (turn !== 'target') return turn
  const p = mark.panel
  const point = new Vector3(...panelPoint(p, mark.x, gripAim(p, mark.y)))
    .applyMatrix4(local.matrixWorld)
    .project(camera)
  return Math.abs(point.x) > 0.94 || Math.abs(point.y) > 0.94 ? 'zoom' : 'target'
}
