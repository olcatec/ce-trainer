/**
 * 「冠動脈を作って学ぶ」の指の操作(2026-12-16 オーナー指示: 1 本指で回すとページを動かせないので、2 本指で回す)。
 * - 2 本指: 2 本の中点を動かすと回す(1 画素 0.35°・マウスのドラッグと同じ)。間を広げる・狭めると近づける・離す
 *   (zoomAt がその位置で操作を返したときだけ。3D の上)。このときだけページのスクロールとズームを止める
 * - 1 本指: 動かさずに離したら「押した」(血管を選んで病変を置く)。動かせばページのスクロールのまま
 * マウス・ペンは useViewerGestures(ポインタのイベント)で扱う。こちらはタッチのイベントだけ。
 * touchmove でスクロールを止めるので、リスナーは passive にしない(attach で付ける)
 */
import { dragAngles } from '@/sim/cath/quiz/angleControl'
import type { CarmAngles } from '@/sim/shared/xray/carmCamera'
import type { ZoomControl } from '@/components/cath/play/useViewerGestures'

/** 押したとみなす、指の動きの上限(画素) */
const TAP_SLOP_PX = 10

export interface TouchGestureOptions {
  /** 画面の位置(clientX・clientY)で近づける・離すができるならその操作 */
  zoomAt(x: number, y: number): ZoomControl | null
  /** 1 本指で押した(clientX・clientY) */
  onTap(x: number, y: number): void
  /** 指が触れた(全画面に入るなど、操作の中でしかできないことに使う) */
  onTouch?(): void
}

function _mid(a: Touch, b: Touch): { x: number; y: number } {
  return { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 }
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
  let _two: {
    x: number
    y: number
    distance: number
    start: CarmAngles
    zoom: number
    control: ZoomControl | null
  } | null = null

  function _startTwo(touches: Touch[]): void {
    const [a, b] = [touches[0]!, touches[1]!]
    const mid = _mid(a, b)
    const control = options.zoomAt(mid.x, mid.y)
    _two = {
      ...mid,
      distance: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
      start: { ...angles },
      zoom: control?.get() ?? 1,
      control
    }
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
      const [a, b] = [touches[0]!, touches[1]!]
      const mid = _mid(a, b)
      Object.assign(angles, dragAngles(_two.start, mid.x - _two.x, mid.y - _two.y))
      if (_two.control) {
        const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
        _two.control.set((_two.zoom * distance) / _two.distance)
      }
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
