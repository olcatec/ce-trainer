/**
 * バーチャル冠動脈と心カテの結果画面の指の操作。
 * - 2 本指: 2 本の中点を動かすと回す(1 画素 0.35°・マウスのドラッグと同じ)。間を広げる・狭めると近づける・離す
 *   (zoomAt がその位置で操作を返したときだけ。3D の上)。このときだけページのスクロールとズームを止める
 * - 1 本指: 動かさずに離したら「押した」(血管を選んで病変を置く)。動かせばページのスクロールのまま
 * マウス・ペンは useViewerGestures(ポインタのイベント)で扱う。こちらはタッチのイベントだけ。
 * touchmove でスクロールを止めるので、リスナーは passive にしない(attach で付ける)
 */
import { startTwoFingerGesture, type ZoomControl } from '@/components/cath/twoFingerGesture'
import type { CarmAngles } from '@/sim/shared/xray/carmCamera'

/** 押したとみなす、指の動きの上限(画素) */
const TAP_SLOP_PX = 10

export interface TouchGestureOptions {
  /** 画面の位置(clientX・clientY)で近づける・離すができるならその操作 */
  zoomAt: (x: number, y: number) => ZoomControl | null
  /** 1 本指で押した(clientX・clientY) */
  onTap: (x: number, y: number) => void
  /** 指が触れた(全画面に入るなど、操作の中でしかできないことに使う) */
  onTouch?: () => void
}

export function useTouchGestures(angles: CarmAngles, options: TouchGestureOptions) {
  let _element: HTMLElement | null = null
  /**
   * この要素の上で始まった指だけ(event.touches は画面のすべての指。3D に重ねたジョイパッドを
   * 押さえている指を数えると、もう 1 本で押しても 2 本指の操作になってしまう)
   */
  const _own = (list: TouchList): Touch[] =>
    [...list].filter(touch => _element?.contains(touch.target as Node) ?? false)
  let _tap: { id: number; x: number; y: number } | null = null
  let _two: ReturnType<typeof startTwoFingerGesture> | null = null

  function _startTwo(touches: Touch[]): void {
    _two = startTwoFingerGesture(angles, touches[0]!, touches[1]!, options.zoomAt)
  }

  function start(event: TouchEvent): void {
    options.onTouch?.()
    const touches = _own(event.touches)
    if (touches.length === 1) {
      const touch = touches[0]!
      _tap = { id: touch.identifier, x: touch.clientX, y: touch.clientY }
      _two = null
    } else {
      _tap = null
      if (touches.length === 2) _startTwo(touches)
      else _two = null
    }
  }

  function move(event: TouchEvent): void {
    const touches = _own(event.touches)
    if (touches.length === 2 && _two) {
      if (event.cancelable) event.preventDefault()
      _two(touches[0]!, touches[1]!)
      return
    }
    if (_tap && touches.length === 1) {
      const touch = touches[0]!
      if (Math.hypot(touch.clientX - _tap.x, touch.clientY - _tap.y) > TAP_SLOP_PX) _tap = null
    }
  }

  function end(event: TouchEvent): void {
    const touches = _own(event.touches)
    const remaining = touches.length
    if (remaining === 0) {
      const tap = _tap
      _tap = null
      _two = null
      const touch = [...event.changedTouches].find(t => t.identifier === tap?.id)
      if (tap && touch && event.type === 'touchend') options.onTap(touch.clientX, touch.clientY)
      return
    }
    // 2 本のうち 1 本を離した: 残りの指で押したことにはしない。3 本目を離したら 2 本で続ける
    _tap = null
    if (remaining === 2) _startTwo(touches)
    else _two = null
  }

  /** 要素にリスナーを付ける(touchmove を passive にしない)。外す関数を返す */
  function attach(element: HTMLElement): () => void {
    _element = element
    element.addEventListener('touchstart', start, { passive: true })
    element.addEventListener('touchmove', move, { passive: false })
    element.addEventListener('touchend', end)
    element.addEventListener('touchcancel', end)
    return () => {
      element.removeEventListener('touchstart', start)
      element.removeEventListener('touchmove', move)
      element.removeEventListener('touchend', end)
      element.removeEventListener('touchcancel', end)
      if (_element === element) _element = null
    }
  }

  return { attach }
}
