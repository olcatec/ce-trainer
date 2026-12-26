import type { MessageKey } from '@/i18n'
import { UNITS } from '@/sim/cleaning/units'
import { NEW_NAMES } from '@/sim/cleaning/catalog'
import { cleaningAssets } from '@/sim/cleaning/assets'

const _original = {
  'patient-monitor': 1,
  'infusion-pump': 1,
  defibrillator: 2,
  'temporary-pacemaker': 2,
  'pulse-oximeter': 2,
  'dialysis-console': 3
} as const
export type Original = keyof typeof _original
export type Extra = keyof typeof NEW_NAMES
export type Device = Original | Extra
export const EXTRA = (Object.keys(NEW_NAMES) as Extra[]).filter(
  id => !!cleaningAssets['./models/' + id + '.glb']
)
export const CLEANING_LEVELS: Record<Device, 1 | 2 | 3> = {
  ..._original,
  ...(Object.fromEntries(EXTRA.map(id => [id, 2])) as Record<Extra, 2>)
}
export const ORIGINALS: Original[] = [
  'patient-monitor',
  'infusion-pump',
  'defibrillator',
  'dialysis-console',
  'temporary-pacemaker',
  'pulse-oximeter'
]
export const DEVICES: Device[] = [...ORIGINALS, ...EXTRA]
export function unitName(device: Device, unit = 0) {
  return UNITS[device]?.[unit] ?? NAMES[device]
}
export const NAMES: Record<Device, MessageKey> = {
  ...NEW_NAMES,
  'patient-monitor': '生体情報モニタ',
  'infusion-pump': '輸液ポンプ',
  defibrillator: '除細動器',
  'temporary-pacemaker': '体外式ペースメーカ',
  'pulse-oximeter': 'パルスオキシメータ',
  'dialysis-console': '透析用監視装置'
}
export const GEAR = [
  {
    name: '標準クロス',
    at: 0,
    radius: 10,
    color: '#44dcca',
    detail: '小さな区画も狙いやすい基本の布'
  },
  { name: '大判クロス', at: 2, radius: 16, color: '#71baff', detail: '平らな面を広くカバー' },
  {
    name: '細部用パッド',
    at: 5,
    radius: 12,
    color: '#f7bc58',
    detail: '標準クロスより縁を広く拭ける'
  },
  {
    name: 'フィットクロス',
    at: 6,
    radius: 18,
    color: '#c6a4ff',
    detail: '縁や曲面でも広い拭き幅を保つ'
  },
  { name: '特大クロス', at: 12, radius: 21, color: '#ff87a4', detail: '平らな面で最も広く拭ける' }
] as const
/** おまかせ中の持ち替え専用。装備の選択肢や獲得条件には追加しない。 */
export const FOLDED = GEAR.length
export const TOOLS = GEAR.map(tool => tool.name)
export const REWARDS: Record<number, MessageKey> = {
  2: '大判クロスを獲得！ 広い面をひと拭き',
  4: 'パルスオキシメータが登場！',
  6: 'フィットクロスを獲得！ 縁と曲面を広く清拭',
  12: '特大クロスを獲得！ 広い面を一気に清拭',
  5: '細部用パッドを獲得！ 縁の仕上げをサポート',
  8: '仕上げライトを獲得！ 残った汚れを強調',
  10: '透析用監視装置が登場！'
}

export const RARE: Device = 'temporary-pacemaker'

/** 6〜10台目で初登場。次は6台ごとに1台。大型機器の枠と重ならないようにする。 */
export function rareAt(index: number, draw: number) {
  if (index < 5) return false
  const block = Math.floor((index - 5) / 6)
  const start = 5 + block * 6
  const slots = Array.from({ length: 5 }, (_, i) => start + i).filter(n => n < 10 || n % 4 !== 2)
  let x = (draw + Math.imul(block + 1, 0x9e3779b9)) >>> 0
  x = Math.imul(x ^ (x >>> 16), 0x21f0aaad)
  x = Math.imul(x ^ (x >>> 15), 0x735a2d97)
  return slots[((x ^ (x >>> 15)) >>> 0) % slots.length] === index
}

function _special(index: number, finished: number, draw: number): Device | undefined {
  if (index < 5) return
  if (rareAt(index, draw)) return RARE
  if (index >= 17 && EXTRA.length) {
    if (finished >= 10 && index % 24 === 22) return 'dialysis-console'
    if (finished >= 4 && index % 24 === 10) return 'pulse-oximeter'
    return
  }
  if (finished >= 10 && index % 4 === 2) return 'dialysis-console'
  if (finished >= 4 && index >= 5) {
    const start = index - ((index - 5) % 6)
    const slot = [start, start + 1, start + 2].find(
      i => !rareAt(i, draw) && !(finished >= 10 && i % 4 === 2)
    )
    if (index === slot) return 'pulse-oximeter'
  }
}
export function deviceAt(
  index: number,
  finished: number,
  draw = 0,
  sequence?: number,
  order: readonly Device[] = ['patient-monitor', 'infusion-pump', 'defibrillator', ...EXTRA]
): Device {
  const reserved = _special(index, finished, draw)
  if (reserved) return reserved
  let n = sequence ?? 0
  if (sequence === undefined) for (let i = 0; i < index; i++) if (!_special(i, finished, draw)) n++
  return order[n % order.length]!
}
export function toolFor(finished: number, manual: number, edge: boolean, trial: boolean) {
  if (manual >= 0 && GEAR[manual] && finished >= GEAR[manual].at) return manual
  if (edge) return finished >= 6 ? 3 : finished >= 5 ? 2 : 0
  return finished >= 12 ? 4 : finished >= 2 || trial ? 1 : 0
}

/** おまかせでは細部への持ち替え後も、解放済みの広い布の幅を保つ。標準幅を10とする。 */
export function wipeRadius(finished: number, manual: number, trial: boolean, boosted: boolean) {
  const flat = toolFor(finished, manual, false, trial)
  const edge = toolFor(finished, manual, true, trial)
  return Math.max(GEAR[flat]!.radius, GEAR[edge]!.radius) + (boosted ? 4 : 0)
}
