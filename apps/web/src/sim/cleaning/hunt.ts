import { VIEWS } from '@/sim/cleaning/exterior'
import { panelMask, type Panel } from '@/sim/cleaning/faces'

// 生体情報モニタの外装。記録部や端子を避けた位置をパネルの格子で指定。
const _spots = [
  { face: 'back', x: 31, y: 72 },
  { face: 'left', x: 15, y: 52 },
  { face: 'right', x: 16, y: 37 },
  { face: 'back', x: 78, y: 32 },
  { face: 'left', x: 14, y: 81 },
  { face: 'right', x: 17, y: 75 }
] as const
export function huntPanel(seed: number) {
  const spot = _spots[seed % _spots.length]!
  return VIEWS['patient-monitor'].panels.find(p => p.face === spot.face)!
}

/** 1か所だけ残した薄い汚れ。表示も判定も同じ楕円の内側に限定する。 */
export function huntMask(panel: Panel, seed: number) {
  const { width, height, cells } = panelMask(panel)
  const { x, y } = _spots[seed % _spots.length]!
  const layers = new Uint8Array(cells.length)
  const detail = new Uint8Array(cells.length)
  for (let n = 0; n < cells.length; n++) {
    const d = 9 * ((n % width) - x) ** 2 + 4 * (Math.floor(n / width) - y) ** 2
    if (!cells[n] || d > 576) cells[n] = 0
    else {
      layers[n] = 1
      detail[n] = 255 - Math.floor((d * 200) / 576)
    }
  }
  return { width, height, cells, layers, detail }
}
