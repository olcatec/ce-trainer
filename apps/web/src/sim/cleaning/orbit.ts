/** 2点の中心と間隔。単位はCSSピクセル。 */
export interface Pair {
  x: number
  y: number
  distance: number
}
export function pairOf(
  a: Pick<PointerEvent, 'clientX' | 'clientY'>,
  b: Pick<PointerEvent, 'clientX' | 'clientY'>
): Pair {
  return {
    x: (a.clientX + b.clientX) / 2,
    y: (a.clientY + b.clientY) / 2,
    // 指が重なる瞬間に倍率が跳ねないようにする。
    distance: Math.max(16, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY))
  }
}

/** 中点の移動と間隔の変化を同じフレームで適用する。 */
export class Orbit {
  private _prev: Pair
  private _time: number
  private _samples = 0
  private _vx = 0
  private _vy = 0
  constructor(pair: Pair, now: number) {
    this._prev = pair
    this._time = now
  }
  update(pair: Pair, now: number) {
    const prev = this._prev
    const dx = pair.x - prev.x,
      dy = pair.y - prev.y
    // ぶれの範囲では各自の基準点を残す。ゆっくり動かしても差分が累積する。
    const rotate = Math.hypot(dx, dy) >= 1.6
    const zoom = Math.abs(pair.distance - prev.distance) >= 2.5
    if (!rotate && !zoom) return
    this._prev = {
      x: rotate ? pair.x : prev.x,
      y: rotate ? pair.y : prev.y,
      distance: zoom ? pair.distance : prev.distance
    }
    const dt = now - this._time
    this._time = now
    // 拡大・縮小しながら狙った向きで離したときは、そこで止める。
    this._samples = zoom ? 0 : dt > 85 ? 1 : this._samples + 1
    this._vx = dx / Math.max(12, dt)
    this._vy = dy / Math.max(12, dt)
    return {
      dx: rotate ? dx : 0,
      dy: rotate ? dy : 0,
      scale: this._prev.distance / prev.distance
    }
  }
  tail(now: number) {
    if (this._samples < 2 || now - this._time > 70) return
    const speed = Math.hypot(this._vx, this._vy)
    if (speed < 0.15) return
    const distance = Math.min(18, 22 * speed)
    return { x: (distance * this._vx) / speed, y: (distance * this._vy) / speed }
  }
}

export function makeCoast(move: (x: number, y: number) => void) {
  let frame = 0
  function stop() {
    cancelAnimationFrame(frame)
    frame = 0
  }
  function start(orbit: Orbit) {
    stop()
    const start = performance.now()
    const delta = orbit.tail(start)
    if (!delta || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let last = 0
    function step(now: number) {
      if (!delta) return
      const t = Math.min(1, Math.max(0, (now - start) / 145))
      const progress = 1 - (1 - t) ** 3
      move(delta.x * (progress - last), delta.y * (progress - last))
      last = progress
      if (t < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
  }
  return { start, stop }
}
