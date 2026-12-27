/** 検出器から見た患者の向き。冠動脈 3D と同じ +Z を上にしたカメラで投影する。 */
import { Vector3 } from 'three'
import { beamDirection, type CarmAngles } from '@/sim/shared/xray/carmCamera'

const _axes = [
  { label: '左', axis: new Vector3(1, 0, 0), color: '#93c5fd' },
  { label: '右', axis: new Vector3(-1, 0, 0), color: '#93c5fd' },
  { label: '前', axis: new Vector3(0, -1, 0), color: '#5eead4' },
  { label: '背', axis: new Vector3(0, 1, 0), color: '#5eead4' },
  { label: '頭', axis: new Vector3(0, 0, 1), color: '#fde68a' },
  { label: '足', axis: new Vector3(0, 0, -1), color: '#fde68a' }
] as const

export function patientDirections(angles: CarmAngles) {
  const front = beamDirection(angles)
  const right = new Vector3(0, 0, 1).cross(front).normalize()
  const up = front.clone().cross(right)
  const points = _axes
    .map(({ label, axis, color }) => {
      const depth = axis.dot(front)
      const scale = 34 / (1 - 0.32 * depth)
      return { label, color, depth, x: scale * axis.dot(right), y: -scale * axis.dot(up) }
    })
    .sort((a, b) => b.depth - a.depth)
  // 正面や側面では手前の文字と重なる奥の文字を省く。
  const visible: typeof points = []
  for (const point of points) {
    if (!visible.some(p => Math.hypot(point.x - p.x, point.y - p.y) < 19)) visible.push(point)
  }
  return visible.reverse()
}
