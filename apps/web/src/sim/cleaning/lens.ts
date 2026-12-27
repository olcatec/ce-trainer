import type { Point } from '@/sim/cleaning/gestures'

/** 指先の拡大鏡。WebGL描画の直後、同じフレームから指の下の小領域だけを写す。 */
export function makeLens(source: HTMLCanvasElement, lens: HTMLCanvasElement) {
  const ctx = lens.getContext('2d', { alpha: false })
  let last = -Infinity
  let point: Point | undefined
  function draw(now: number) {
    if (!ctx || !point) return false
    if (now - last < 32) return true
    last = now
    const w = source.width,
      h = source.height
    const x = ((point.x + 1) * w) / 2,
      y = ((1 - point.y) * h) / 2
    const size = Math.max(1, (w * 76) / Math.max(1, source.clientWidth))
    ctx.fillStyle = '#e6f4f8'
    ctx.fillRect(0, 0, lens.width, lens.height)
    ctx.drawImage(source, x - size / 2, y - size / 2, size, size, 0, 0, lens.width, lens.height)
    point = undefined
    return false
  }
  return {
    draw,
    track(p?: Point) {
      point = p
      if (!p) last = -Infinity
    }
  }
}
