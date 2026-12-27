import type { Panel } from '@/sim/cleaning/faces'
import type { Original } from '@/sim/cleaning/devices'

/** 正面から測った操作部の中心、縁の半径、パネルからの高さ。単位はモデル座標の千分の一。 */
export type Control = readonly [x: number, y: number, radius: number, rise: number]
export const CONTROLS: Record<Original, readonly Control[]> = {
  'patient-monitor': [
    [-81, 26, 5, 1],
    [0, 27, 5, 1],
    [18, 27, 5, 1],
    [37, 27, 5, 1],
    [55, 27, 5, 1],
    [80, 26, 9, 7]
  ],
  'infusion-pump': [[21, 387, 6, 5]],
  'temporary-pacemaker': [
    [-15, 15, 5, 2],
    [0, 15, 5, 2],
    [15, 15, 5, 2],
    [15, 35, 6, 6],
    [15, 56, 6, 6],
    [15, 76, 6, 6],
    [15, 95, 6, 6]
  ],
  'pulse-oximeter': [
    [59, 55, 6, 2],
    [59, 77, 6, 2],
    [59, 98, 6, 2]
  ],
  defibrillator: [
    [65, 45, 7, 0],
    [65, 70, 5, 0],
    [72, 104, 12, 8]
  ],
  'dialysis-console': [
    [38, 697, 5, 12],
    [53, 697, 5, 12],
    [69, 697, 5, 12],
    [84, 697, 5, 12]
  ]
}

/** ダイヤルの周囲、支柱の継ぎ目、くぼみの外周。0は通常、1は細部、2は汚れのたまる縁。 */
export function detailMap(p: Panel, width: number, height: number, cells: Uint8Array) {
  const map = new Uint8Array(cells.length)
  if (!p.controls && !p.postRadius && !p.exclude && !p.radius) return map
  const controls = p.controls?.map(([x, y, r]) => ({
    x: Math.floor(((x - p.x) / p.width + 0.5) * width),
    y: Math.floor(((y - p.y) / p.height + 0.5) * height),
    radius: Math.max(2, Math.round((r * width) / p.width))
  }))
  for (let i = 0; i < cells.length; i++) {
    if (!cells[i]) continue
    const x = i % width,
      y = Math.floor(i / width)
    if (p.postRadius) map[i] = Math.min(y, height - 1 - y) < 4 ? 2 : 1
    if (p.radius && !p.underside && Math.min(x, width - 1 - x) < 4) map[i] = 2
    if (controls)
      for (const c of controls) {
        const d = (x - c.x) ** 2 + (y - c.y) ** 2
        if (d <= (c.radius + 3) ** 2) {
          const rim = d >= (c.radius - 1) ** 2 && d <= (c.radius + 1) ** 2
          map[i] = Math.max(map[i]!, rim ? 2 : 1)
        }
      }
    if (p.exclude)
      for (let k = 1; k <= 3; k++) {
        if (
          (x >= k && !cells[i - k]) ||
          (x + k < width && !cells[i + k]) ||
          (y >= k && !cells[i - k * width]) ||
          (y + k < height && !cells[i + k * width])
        ) {
          map[i] = k === 1 ? 2 : 1
          break
        }
      }
    if (map[i] === 2) cells[i] = 2
  }
  return map
}

/** つまみの天面に布と目印を乗せる。 */
export function relief(p: Panel, x: number, y: number) {
  if (p.controls)
    for (const [cx, cy, r, h] of p.controls) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) return h
  return 0
}
