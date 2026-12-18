/** 心カテの冠動脈 3D と透視に共通の 2 本指操作。 */
import { recordTwoFingerRotation } from '@/components/cath/rotationHint'
import { dragAngles, roundAngles } from '@/sim/cath/quiz/angleControl'
import type { CarmAngles } from '@/sim/shared/xray/carmCamera'

export interface ZoomControl {
  get(): number
  set(zoom: number): void
}

type _Point = Pick<Touch, 'clientX' | 'clientY'>
const _distance = (a: _Point, b: _Point) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)

/** 中点の移動で回し、指の間隔で拡大・縮小する。2 本がそろった時点を基準にする。 */
export function startTwoFingerGesture(
  angles: CarmAngles,
  a: _Point,
  b: _Point,
  zoomAt: (x: number, y: number) => ZoomControl | null
) {
  const start = { ...angles }
  const shown = roundAngles(start)
  const x = (a.clientX + b.clientX) / 2
  const y = (a.clientY + b.clientY) / 2
  const distance = Math.max(1, _distance(a, b))
  const control = zoomAt(x, y)
  const zoom = control?.get() ?? 1

  return (p: _Point, q: _Point) => {
    const dx = (p.clientX + q.clientX) / 2 - x
    const dy = (p.clientY + q.clientY) / 2 - y
    const next = dragAngles(start, dx, dy)
    Object.assign(angles, next)
    const span = _distance(p, q)
    control?.set((zoom * span) / distance)

    // ピンチで片方の指のイベントだけが先に届いても、回転を覚えたとはみなさない。
    if (Math.hypot(dx, dy) <= Math.abs(span - distance) / 2) return
    const rotated = roundAngles(next)
    if (shown.lao !== rotated.lao || shown.cranial !== rotated.cranial) recordTwoFingerRotation()
  }
}
