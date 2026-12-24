/** 3D の凡例と同じ色のグループ。左主幹部は左前下行枝と一緒に追う。 */
import { Raycaster, Vector2, type Camera, type Mesh } from 'three'
import { coronaryOf, type CoronaryName } from '@/sim/cath/quiz/findings'

export const VESSEL_GROUPS = ['lad', 'lcx', 'rca'] as const
export type VesselGroup = (typeof VESSEL_GROUPS)[number]
export type VesselFocus = VesselGroup | null

export function vesselGroup(name: CoronaryName): VesselGroup {
  return name === 'lmt' ? 'lad' : name
}

export function segmentGroup(segment: string): VesselGroup {
  return vesselGroup(coronaryOf(segment))
}

/** 血管の表面を直接押した場合は、一番手前の管を選ぶ。区域番号のない細い枝も対象。 */
export function hitVessel(mesh: Mesh, camera: Camera, u: number, v: number): VesselFocus {
  const ray = new Raycaster()
  ray.setFromCamera(new Vector2(2 * u - 1, 1 - 2 * v), camera)
  const hit = ray.intersectObject(mesh, false)[0]
  if (!hit?.face) return null
  const index = mesh.geometry.getAttribute('vesselGroup').getX(hit.face.a)
  return VESSEL_GROUPS[index] ?? null
}
