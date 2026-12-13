/**
 * 左室の AHA 17 区域のブルズアイ(調整の画面で、区域ごとの収縮の倍率を見て、上書きを選ぶ)。
 * 向きは標準のとおり: 上が前壁・左が中隔・右が側壁・下が下壁。外から基部・中部・心尖部、中心が心尖
 */

export interface BullseyeCell {
  /** AHA 17 区域の番号(1〜17) */
  segment: number
  /** SVG の path(中心 0,0・外の半径 100) */
  path: string
  /** 番号を置く位置 */
  label: [number, number]
}

/** 輪の内と外の半径と、区域の数・最初の区域・最初の区域の中心の角度(度。上が 90・反時計回り) */
const RINGS = [
  { inner: 75, outer: 100, count: 6, first: 1 },
  { inner: 50, outer: 75, count: 6, first: 7 },
  { inner: 25, outer: 50, count: 4, first: 13 }
]

function at(radius: number, degrees: number): [number, number] {
  const rad = (degrees * Math.PI) / 180
  // SVG は y が下向き
  return [radius * Math.cos(rad), -radius * Math.sin(rad)]
}

function fixed(p: [number, number]): string {
  return `${p[0].toFixed(2)} ${p[1].toFixed(2)}`
}

/** 区域の扇形。基部・中部は 前壁(上)から反時計回りに 1〜6・7〜12、心尖部は 前壁・中隔・下壁・側壁 */
export function bullseyeCells(): BullseyeCell[] {
  const cells: BullseyeCell[] = []
  for (const ring of RINGS) {
    const width = 360 / ring.count
    for (let k = 0; k < ring.count; k++) {
      const center = 90 + k * width
      const [a, b] = [center - width / 2, center + width / 2]
      const path =
        `M ${fixed(at(ring.outer, a))} A ${ring.outer} ${ring.outer} 0 0 0 ${fixed(at(ring.outer, b))} ` +
        `L ${fixed(at(ring.inner, b))} A ${ring.inner} ${ring.inner} 0 0 1 ${fixed(at(ring.inner, a))} Z`
      cells.push({
        segment: ring.first + k,
        path,
        label: at((ring.inner + ring.outer) / 2, center)
      })
    }
  }
  cells.push({
    segment: 17,
    path: 'M -25 0 A 25 25 0 1 0 25 0 A 25 25 0 1 0 -25 0 Z',
    label: [0, 0]
  })
  return cells
}

/** 2 つの色(#rrggbb)の間 */
function mix(from: string, to: string, t: number): string {
  const a = parseInt(from.slice(1), 16)
  const b = parseInt(to.slice(1), 16)
  const channel = (shift: number) => {
    const x = (a >> shift) & 255
    const y = (b >> shift) & 255
    return Math.round(x + (y - x) * Math.min(1, Math.max(0, t)))
  }
  return `#${((channel(16) << 16) | (channel(8) << 8) | channel(0)).toString(16).padStart(6, '0')}`
}

/**
 * 倍率の色。正常(1)は灰色、落ちるほど暖色で濃く(無収縮で赤・奇異性でさらに濃く)、過収縮は青。
 * 色だけに頼らず、区域には倍率の数も書く
 */
export function wallColor(factor: number): string {
  if (factor >= 1) return mix('#e2e8f0', '#2563eb', (factor - 1) / 0.3)
  if (factor >= 0.5) return mix('#e2e8f0', '#f59e0b', (1 - factor) / 0.5)
  if (factor >= 0) return mix('#f59e0b', '#b91c1c', (0.5 - factor) / 0.5)
  return mix('#b91c1c', '#450a0a', -factor / 0.4)
}

/** 色の上の文字は、濃い色では白 */
export function wallInk(factor: number): string {
  return factor < 0.35 || factor > 1.2 ? '#ffffff' : '#0f172a'
}
