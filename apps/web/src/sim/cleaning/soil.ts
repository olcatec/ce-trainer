import type { Device } from '@/sim/cleaning/devices'
import type { Panel } from '@/sim/cleaning/faces'

export const MATERIALS = {
  screen: '表示面',
  controls: '操作部',
  case: '樹脂外装',
  grip: 'グリップ'
} as const
export type Material = keyof typeof MATERIALS
export const STAINS = ['print', 'oil', 'liquid', 'dry', 'blood'] as const
export type Stain = (typeof STAINS)[number]
export const STAIN_LABELS = {
  print: '指紋',
  oil: '皮脂',
  liquid: '薬液跡',
  dry: '乾いた汚れ',
  blood: '模擬血液'
} as const
export const AGENTS = ['清掃剤A', '清掃剤B', '清掃剤C'] as const
export const CODES = ['A', 'B', 'C'] as const
export type Rules = {
  stains: Record<Stain, { layers: number; power: number[] }>
  allowed: Record<Device, Record<Material, string>>
}
export interface Soil {
  stain: Stain
  material: Material
  allowed: string
  layers: number
  power: number[]
}

// 4台目以降は外装に、往復が必要な汚れを混ぜる。
function _stain(device: Device, material: Material, seed: number, index: number): Stain {
  if (material === 'screen') return 'print'
  if (material === 'grip') return 'oil'
  if (material === 'controls') {
    if (device === 'infusion-pump') return seed > 3 && seed % 2 === 1 ? 'dry' : 'liquid'
    if (device === 'defibrillator') return seed % 2 === 0 ? 'blood' : 'dry'
  }
  // 最初に重ね拭きを経験した後も、ときどきひと拭きで終わる台を挟む。
  if (seed >= 4 && index === 2 && (seed <= 6 || seed % 5 < 2))
    return seed % 2 === 0 ? 'dry' : 'blood'
  return (seed + index) % 2 === 0 ? 'oil' : 'liquid'
}

export function soilFor(rules: Rules, device: Device, p: Panel, seed: number, index: number): Soil {
  const material = p.material ?? 'case'
  const stain = _stain(device, material, seed, index)
  return { stain, material, allowed: rules.allowed[device][material], ...rules.stains[stain] }
}

/** おまかせはその材質で使える中で最も層を落とせるもの。手動指定は適合時だけ優先。 */
export function treatment(soil: Soil, manual: number) {
  const compatible = (n: number) => CODES[n] !== undefined && soil.allowed.includes(CODES[n])
  const recommended = CODES.reduce<number>(
    (best, _, n) => (compatible(n) && (best < 0 || soil.power[n]! > soil.power[best]!) ? n : best),
    -1
  )
  const agent = compatible(manual) ? manual : recommended
  const power = soil.power[agent]!
  return {
    agent,
    power,
    recommended,
    fallback: manual >= 0 && agent !== manual,
    passes: Math.ceil(soil.layers / power)
  }
}
