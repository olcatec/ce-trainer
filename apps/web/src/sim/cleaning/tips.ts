import { shallowRef } from 'vue'
import type { Board } from '@/sim/cleaning/board'
import type { MessageKey } from '@/i18n'
import type { Stain } from '@/sim/cleaning/soil'
import type { Device } from '@/sim/cleaning/devices'
import { HISTORY_SOURCES } from '@/sim/cleaning/historySources'

export const LINKS = {
  ...HISTORY_SOURCES,
  ledger: 'https://www.pmda.go.jp/files/000146118.pdf#page=170',
  monitorCheck:
    'https://www.pmda.go.jp/PmdaSearch/kikiDetail/ResultDataSetPDF/670053_302ADBZX00039000_F_02_01#page=2',
  pumpCheck:
    'https://www.pmda.go.jp/PmdaSearch/kikiDetail/ResultDataSetPDF/470068_21300BZZ00595000_A_01_05#page=3',
  shockCheck:
    'https://www.pmda.go.jp/PmdaSearch/kikiDetail/OldPdfData/22600BZX00261000_A_01/1#page=8',
  probeCheck:
    'https://www.pmda.go.jp/PmdaSearch/kikiDetail/ResultDataSetPDF/130371_27B2X00303000043_A_01_01#page=2',
  aedCheck: 'https://www.pmda.go.jp/safety/consultation-for-patients/on-devices/qa/0011.html',
  ventCheck:
    'https://www.pmda.go.jp/PmdaSearch/kikiDetail/ResultDataSetPDF/100001_21500BZG00004000_A_01_15#page=1',
  cableCheck:
    'https://www.pmda.go.jp/PmdaSearch/kikiDetail/ResultDataSetPDF/670053_13B1X00003C00021_A_02_01#page=2',
  dialysisCheck: 'https://www.cdc.gov/dialysis-safety/media/pdfs/env-checklist-508.pdf',
  meterCheck: 'https://www.cdc.gov/injection-safety/hcp/infection-control/index.html',
  cdc: 'https://www.cdc.gov/infection-control/hcp/core-practices/index.html',
  cleaningSteps:
    'https://www.cdc.gov/healthcare-associated-infections/hcp/cleaning-global/procedures.html',
  reprocessing:
    'https://www.cdc.gov/infection-control/hcp/disinfection-sterilization/summary-recommendations.html',
  pumpGuide: 'https://www.pmda.go.jp/files/000146118.pdf#page=164'
}
export interface Tip {
  id: string
  source: keyof typeof LINKS
  text: MessageKey
  device?: Device
  historyFor?: Device[]
  stain?: Stain
}
/** 通常の台をラッシュ後に再開するときは、拭き跡と一緒に元のTipsも戻す。 */
export function useTips(tips: Tip[]) {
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
        chooseTip(tips, index, board.device, previous, board.challenge, read)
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
  read: ReadonlyMap<string, number> = new Map()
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
      (!t.stain || t.stain === stain)
  )
  const stains = candidates.filter(t => t.stain)
  const devices = candidates.filter(t => t.device)
  const pool = stains.length ? stains : devices.length ? devices : candidates
  return pool.reduce((a, b) => ((read.get(b.id) ?? 0) < (read.get(a.id) ?? 0) ? b : a))
}
