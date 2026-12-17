/**
 * 結果の画面の見直し(3D と透視)の、画像の上の操作。
 * 1 本指・マウスのドラッグで回す。2 本指のピンチと、PC のホイールで近づける・離す(その位置で zoom が操作を返したときだけ。3D の上)。
 * 画像の上では指の操作をページのスクロールに渡さない(枠の外を触ればページは動く)
 */
import type { CarmAngles } from '@/sim/shared/xray/carmCamera'
import { dragAngles } from '@/sim/cath/quiz/angleControl'

export interface ZoomControl {
  get(): number
  set(zoom: number): void
}

/** ホイールの 1 画素あたりの倍率の変わり方(指数) */
const WHEEL_RATE = 0.0015
/** タップの間に許す指やマウスのぶれ(CSS 画素) */
const _tapSlopPx = 6

/**
 * zoom は、画面の位置 (x, y)(clientX・clientY。ホイールはマウスの位置、ピンチは 2 本の指の中点)で
 * 近づける・離すができるならその操作(できなければ null)
 */
export function useViewerGestures(
  angles: CarmAngles,
  zoom: (x: number, y: number) => ZoomControl | null,
  onTap?: (x: number, y: number) => void
) {
  const _points = new Map<number, { x: number; y: number }>()
  let _drag: { id: number; x: number; y: number; start: CarmAngles } | null = null
  let _tap = false
  let _pinch: { distance: number; zoom: number; control: ZoomControl } | null = null

  const _distance = () => {
    const [a, b] = [..._points.values()]
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
  }

  /** 残った 1 本の指(かマウス)の、いまの位置から回し始める(指を離したときに角度が跳ばない) */
  function _restartDrag(): void {
    const [entry] = [..._points.entries()]
    _drag = entry ? { id: entry[0], ...entry[1], start: { ...angles } } : null
  }

  function _startPinch(): void {
    const [a, b] = [..._points.values()]
    const control = a && b ? zoom((a.x + b.x) / 2, (a.y + b.y) / 2) : null
    _drag = null
    _pinch = control ? { distance: Math.max(1, _distance()), zoom: control.get(), control } : null
  }

  function down(event: PointerEvent): void {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    _points.set(event.pointerId, { x: event.clientX, y: event.clientY })
    try {
      ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    } catch {
      // 押していない指(合成したイベントなど)は捕まえられない。捕まえなくても動く
    }
    _tap = !!onTap && _points.size === 1
    if (_points.size === 1) _restartDrag()
    else if (_points.size === 2) _startPinch()
  }

  function move(event: PointerEvent): void {
    const point = _points.get(event.pointerId)
    if (!point) return
    point.x = event.clientX
    point.y = event.clientY
    if (_points.size === 1 && _drag?.id === event.pointerId) {
      if (_tap && Math.hypot(point.x - _drag.x, point.y - _drag.y) <= _tapSlopPx) return
      _tap = false
      Object.assign(angles, dragAngles(_drag.start, point.x - _drag.x, point.y - _drag.y))
    } else if (_points.size === 2 && _pinch)
      _pinch.control.set((_pinch.zoom * _distance()) / _pinch.distance)
  }

  function up(event: PointerEvent): void {
    if (!_points.delete(event.pointerId)) return
    if (
      _tap &&
      event.type === 'pointerup' &&
      _drag &&
      Math.hypot(event.clientX - _drag.x, event.clientY - _drag.y) <= _tapSlopPx
    )
      onTap?.(event.clientX, event.clientY)
    _tap = false
    _pinch = null
    // 3 本目の指を離したときは、残った 2 本でピンチを続ける
    if (_points.size === 2) _startPinch()
    else if (_points.size === 1) _restartDrag()
    else if (_points.size === 0) _drag = null
  }

  /**
   * PC のホイール。倍率が変わるときだけページのスクロールを止める
   * (いっぱいまで近づけた・離したときは、ページのスクロールに渡す)
   */
  function wheel(event: WheelEvent): void {
    const control = zoom(event.clientX, event.clientY)
    if (!control) return
    const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1)
    const before = control.get()
    control.set(before * Math.exp(-pixels * WHEEL_RATE))
    if (control.get() !== before) event.preventDefault()
  }

  return { down, move, up, wheel }
}
