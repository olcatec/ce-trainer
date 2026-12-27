import { shallowRef } from 'vue'
import type { Board } from '@/sim/cleaning/board'
import type { MessageKey } from '@/i18n'
import type { Stain } from '@/sim/cleaning/soil'
import type { Device } from '@/sim/cleaning/devices'
import { HISTORY_SOURCES } from '@/sim/cleaning/historySources'
import { CLINICAL_LINKS, CLINICAL_TITLES } from '@/sim/cleaning/clinicalSources'

export const LINKS = { ...HISTORY_SOURCES, ...CLINICAL_LINKS }
export interface Tip {
  id: string
  source: keyof typeof LINKS
  text: MessageKey
  device?: Device
  devices?: Device[]
  page?: number
  section?: string
  detail?: MessageKey
  historyFor?: Device[]
  stain?: Stain
}
export function tipCategory(tip: Tip): MessageKey {
  if (tip.historyFor) return '機器の歴史'
  if (tip.source === 'pmdaGlucose') return '医療安全'
  if (tip.source === 'ceInfection') return '感染対策'
  return tip.source.startsWith('ce') ? '業務指針' : '学会資料'
}

export function tipReference({ source, page, section }: Tip) {
  const title =
    source in CLINICAL_TITLES ? CLINICAL_TITLES[source as keyof typeof CLINICAL_TITLES] : undefined
  const href = LINKS[source] + (page ? '#page=' + page : '')
  return { title, href, page, section }
}

/** 通常の台をラッシュ後に再開するときは、拭き跡と一緒に元のTipsも戻す。 */
export function useTips(tips: Tip[], draw = 0) {
  const tip = shallowRef<Tip>(tips[0]!)
  let previous: Tip | undefined
  let held: Tip | undefined
  // 再挑戦で台数がリセットされても、実際に表示した話題は後に回す。
  const read = new Map<string, number>()
  let order = 0
  return {
    tip,
    read() {
      if (previous === tip.value) return
      previous = tip.value
      if (!previous.historyFor) read.set(previous.id, ++order)
    },
    hold() {
      held = tip.value
    },
    show(index: number, board: Pick<Board, 'rush' | 'device' | 'challenge'>) {
      tip.value =
        (!board.rush && held) ||
        chooseTip(tips, index, board.device, previous, board.challenge, read, draw)
      if (!board.rush) held = undefined
    }
  }
}

export function chooseTip(
  tips: Tip[],
  index: number,
  device: Device,
  previous?: Tip,
  stain?: Stain,
  read: ReadonlyMap<string, number> = new Map(),
  draw = 0
) {
  // 最初の台に重点汚れがなければ歴史を紹介。その後は3台ごとに汚れがあっても紹介する。
  if ((index === 0 && !stain) || index % 3 === 2) {
    const stories = tips.filter(t => t.historyFor?.includes(device) && t.text !== previous?.text)
    if (stories.length) return stories[Math.floor((index + 1) / 3) % stories.length]!
  }
  const candidates = tips.filter(
    t =>
      !t.historyFor &&
      t.text !== previous?.text &&
      (!t.device || t.device === device) &&
      (!t.devices || t.devices.includes(device)) &&
      (!t.stain || t.stain === stain)
  )
  // 同じ汚れや機器が続いても、読んだ話題より未読を優先する。
  const unread = candidates.filter(t => !read.has(t.id))
  if (!unread.length)
    return candidates.reduce((a, b) => (read.get(b.id)! < read.get(a.id)! ? b : a))
  const stains = unread.filter(t => t.stain)
  const devices = unread.filter(t => t.device || t.devices)
  const pool = stains.length ? stains : devices.length ? devices : unread
  return pool[draw % pool.length]!
}
