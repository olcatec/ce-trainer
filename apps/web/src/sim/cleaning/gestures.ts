import { Orbit, makeCoast, pairOf } from '@/sim/cleaning/orbit'

/** キャンバスの正規化座標。中央が原点で右・上が正。 */
export interface Point {
  x: number
  y: number
}
interface Gestures {
  enabled: () => boolean
  wipe: (points: Point[], touch: boolean) => void
  lift: () => void
  move: (x: number, y: number, scale: number, wheelAt?: Point) => boolean
  learned: () => void
}

function _point(r: DOMRect, x: number, y: number): Point {
  return { x: ((x - r.left) / r.width) * 2 - 1, y: 1 - ((y - r.top) / r.height) * 2 }
}

// 端末が移動イベントをまとめても、区画の外から外への速いひと拭きを拾う。
export function strokePoints(rect: DOMRect, from: PointerEvent, to: PointerEvent, start: boolean) {
  const points: Point[] = []
  let x = from.clientX,
    y = from.clientY
  if (start) points.push(_point(rect, x, y))
  const samples = from !== to && to.type === 'pointermove' ? (to.getCoalescedEvents?.() ?? []) : []
  for (const e of [...samples, to]) {
    const dx = e.clientX - x,
      dy = e.clientY - y
    const steps = Math.min(256, Math.ceil(Math.hypot(dx, dy) / 3))
    for (let i = 1; i <= steps; i++)
      points.push(_point(rect, x + (dx * i) / steps, y + (dy * i) / steps))
    x = e.clientX
    y = e.clientY
  }
  return points
}

export function bindGestures(canvas: HTMLCanvasElement, actions: Gestures) {
  const pointers = new Map<number, PointerEvent>()
  const abort = new AbortController()
  const signal = abort.signal
  let pending = false,
    rotating = false,
    resumed = false
  let frame = 0
  let orbit: Orbit | undefined
  const coast = makeCoast((x, y) => actions.move(x, y, 1))
  function _pair() {
    const [a, b] = pointers.values()
    if (a && b && pointers.size === 2) return pairOf(a, b)
  }
  function _begin() {
    const pair = _pair()
    orbit = pair ? new Orbit(pair, performance.now()) : undefined
  }
  function _rotate() {
    cancelAnimationFrame(frame)
    frame = 0
    const pair = _pair()
    const delta = pair && orbit?.update(pair, performance.now())
    if (!delta) return
    // 中点は回転量にだけ使う。ズームの中心にするとピンチのたびに機器が流れる。
    const { dx, dy, scale } = delta
    if (actions.move(dx, dy, scale)) actions.learned()
  }
  function _draw(prev: PointerEvent, event: PointerEvent) {
    const points = strokePoints(canvas.getBoundingClientRect(), prev, event, pending)
    pending = false
    if (points.length) actions.wipe(points, event.pointerType === 'touch')
  }
  function _down(event: PointerEvent) {
    if (!actions.enabled() || (event.button !== 0 && event.button !== 2)) return
    event.preventDefault()
    coast.stop()
    canvas.setPointerCapture(event.pointerId)
    pointers.set(event.pointerId, event)
    rotating = pointers.size > 1 || event.button === 2
    resumed = false
    pending = !rotating
    _begin()
    if (rotating) actions.lift()
    else if (event.pointerType !== 'touch') _draw(event, event)
  }
  function _move(event: PointerEvent) {
    const prev = pointers.get(event.pointerId)
    if (!prev) return
    event.preventDefault()
    const dx = event.clientX - prev.clientX,
      dy = event.clientY - prev.clientY
    if ((resumed || (pending && event.pointerType === 'touch')) && Math.hypot(dx, dy) < 6) return
    pointers.set(event.pointerId, event)
    if (!rotating) {
      if (resumed) {
        coast.stop()
        resumed = false
        pending = true
      }
      _draw(prev, event)
      return
    }
    if (pointers.size === 2) {
      if (!frame) frame = requestAnimationFrame(_rotate)
    } else if (pointers.size === 1 && event.buttons & 2) {
      actions.move(dx, dy, 1)
    }
  }
  function _end(event: PointerEvent) {
    const prev = pointers.get(event.pointerId)
    if (!prev) return
    if (frame) _rotate()
    if (orbit && event.type === 'pointerup' && event.pointerType === 'touch') coast.start(orbit)
    if (event.type !== 'pointerup') coast.stop()
    pointers.delete(event.pointerId)
    _begin()
    if (!rotating && !resumed && event.type === 'pointerup') _draw(prev, event)
    pending = false
    if (!pointers.size) {
      rotating = resumed = false
      actions.lift()
    } else if (pointers.size === 1 && event.pointerType === 'touch') {
      // 回転後は残った指を動かしたときだけ、回転終了位置から新しい清拭を始める。
      rotating = false
      resumed = true
    }
  }
  function clear() {
    cancelAnimationFrame(frame)
    frame = 0
    coast.stop()
    orbit = undefined
    pointers.clear()
    pending = rotating = resumed = false
  }
  canvas.addEventListener('pointerdown', _down, { signal })
  canvas.addEventListener('pointermove', _move, { signal })
  for (const name of ['lostpointercapture', 'pointercancel', 'pointerup'] as const)
    canvas.addEventListener(name, _end, { signal })
  canvas.addEventListener('contextmenu', e => e.preventDefault(), { signal })
  canvas.addEventListener(
    'wheel',
    event => {
      if (pointers.size || !actions.enabled()) return
      event.preventDefault()
      coast.stop()
      actions.move(
        0,
        0,
        Math.exp(-event.deltaY * 0.001),
        _point(canvas.getBoundingClientRect(), event.clientX, event.clientY)
      )
    },
    { signal, passive: false }
  )
  return {
    clear,
    dispose: () => {
      clear()
      abort.abort()
    }
  }
}
