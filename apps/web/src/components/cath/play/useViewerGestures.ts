/** 見直しとバーチャル冠動脈の画像操作。指は useTouchGestures に任せ、ここではマウスとペンを扱う。 */
import { onBeforeUnmount, onMounted, type Ref } from 'vue'
import { useTouchGestures, type TouchGestureOptions } from '@/components/cath/useTouchGestures'
import { dragAngles } from '@/sim/cath/quiz/angleControl'
import type { CarmAngles } from '@/sim/shared/xray/carmCamera'

const _wheelRate = 0.0015
const _tapSlopPx = 6

export function useViewerGestures(
  element: Ref<HTMLElement | null>,
  angles: CarmAngles,
  options: TouchGestureOptions
) {
  const touch = useTouchGestures(angles, options)
  let _detachTouch: (() => void) | undefined
  let _drag: { id: number; x: number; y: number; start: CarmAngles; tap: boolean } | null = null

  function down(event: PointerEvent): void {
    if (event.pointerType === 'touch' || event.button !== 0) return
    _drag = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      start: { ...angles },
      tap: true
    }
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  }

  function move(event: PointerEvent): void {
    if (!_drag || _drag.id !== event.pointerId) return
    const dx = event.clientX - _drag.x
    const dy = event.clientY - _drag.y
    if (_drag.tap && Math.hypot(dx, dy) <= _tapSlopPx) return
    _drag.tap = false
    Object.assign(angles, dragAngles(_drag.start, dx, dy))
  }

  function up(event: PointerEvent): void {
    if (!_drag || _drag.id !== event.pointerId) return
    const { x, y, tap } = _drag
    _drag = null
    if (
      tap &&
      event.type === 'pointerup' &&
      Math.hypot(event.clientX - x, event.clientY - y) <= _tapSlopPx
    )
      options.onTap(event.clientX, event.clientY)
  }

  /**
   * PC のホイール。倍率が変わるときだけページのスクロールを止める
   * (いっぱいまで近づけた・離したときは、ページのスクロールに渡す)
   */
  function wheel(event: WheelEvent): void {
    const control = options.zoomAt(event.clientX, event.clientY)
    if (!control) return
    const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1)
    const before = control.get()
    control.set(before * Math.exp(-pixels * _wheelRate))
    if (control.get() !== before) event.preventDefault()
  }

  onMounted(() => {
    if (element.value) _detachTouch = touch.attach(element.value)
  })
  onBeforeUnmount(() => _detachTouch?.())

  return { down, move, up, wheel }
}
