import type { Soil } from '@/sim/cleaning/soil'

/** 薄い曇りは1層。濃い場所を決める格子と描画用の濃淡は同じ楕円から作る。 */
export function pattern(
  cells: Uint8Array,
  width: number,
  height: number,
  soil: Soil,
  seed: number,
  fine?: Uint8Array
) {
  if (cells.length !== width * height || !cells.some(Boolean))
    throw new Error('清拭範囲を確認してください')
  const layers = cells.map(cell => Number(cell !== 0))
  const detail = new Uint8Array(cells.length)
  let state = seed >>> 0
  function _next(limit: number) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return (state >>> 8) % limit
  }
  function _spot(cx: number, cy: number, rx: number, ry: number, slope: number) {
    const scale = rx * rx * ry * ry
    for (let y = Math.max(0, cy - ry); y <= Math.min(height - 1, cy + ry); y++) {
      const dy = y - cy
      const center = cx + ((dy * slope) >> 3)
      for (let x = Math.max(0, center - rx); x <= Math.min(width - 1, center + rx); x++) {
        const n = y * width + x
        if (!cells[n]) continue
        const d = (x - center) ** 2 * ry * ry + dy * dy * rx * rx
        if (d > scale) continue
        detail[n] = Math.max(detail[n]!, 255 - Math.floor((d * 217) / scale))
        layers[n] = soil.layers
      }
    }
  }
  const count = Math.max(2, Math.floor(cells.length / 970))
  const offset = _next(cells.length)
  for (let i = 0; i < count; i++) {
    let n = i === 0 ? offset : _next(cells.length)
    while (!cells[n]) n = (n + 1) % cells.length
    const x = n % width,
      y = Math.floor(n / width)
    const r = 4 + _next(6)
    switch (soil.stain) {
      case 'print':
        _spot(x, y, r, r + 3, _next(9) - 4)
        break
      case 'oil':
        _spot(x, y, r + 6, r, _next(17) - 8)
        break
      case 'liquid':
        _spot(x, y, r, r, 0)
        _spot(x + r + 4, y - 4, 2, 2, 0)
        break
      case 'dry':
        for (let j = 0; j < 5; j++) _spot(x + _next(11) - 5, y + _next(9) - 4, r, r - 2, 3)
        _spot(x, y, 3, 3, 0)
        break
      case 'blood':
        _spot(x, y, r - 1, r + 1, 2)
        for (let j = 0; j < 4; j++) {
          const size = 1 + _next(3)
          _spot(x + _next(23) - 11, y + _next(25) - 12, size, size, 0)
        }
    }
  }
  // 周囲の曇りと同じ格子に重ねる。継ぎ目の濃い跡にもその区画の薬剤と層数を使う。
  if (fine)
    for (let i = 0; i < fine.length; i++) {
      if (!cells[i] || fine[i] !== 2) continue
      detail[i] = Math.max(detail[i]!, 145 + _next(96))
      layers[i] = soil.layers
    }
  return { layers, detail }
}
