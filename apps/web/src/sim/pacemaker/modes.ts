/** ペースメーカーのモードと、部屋(心房・心室)との関係 */
import type { Chamber } from './types'

/**
 * AOO・VOO・DOO は非同期(自己の興奮を感知しない)。DDI は心房に追従しない。
 * ADI は心室ペーシング抑制(心房優先型)の中だけで使い、選べない
 */
export type Mode = 'AAI' | 'VVI' | 'DDD' | 'DDI' | 'AOO' | 'VOO' | 'DOO' | 'ADI'

/** 心室ペーシング抑制 */
export type VpMin = 'off' | 'av_search' | 'atrial_priority'

/** 心房リードのある機種で選べるモード */
export const MODES: readonly Mode[] = ['AAI', 'VVI', 'DDD', 'DDI', 'AOO', 'VOO', 'DOO']

/** 心房リードの無い機種で選べるモード */
export const SINGLE_CHAMBER_MODES: readonly Mode[] = ['VVI', 'VOO']

/** その部屋の閾値テストに使えるモード(測る部屋を刺激するもの) */
export const TEST_MODES: Record<Chamber, readonly Mode[]> = {
  a: ['AAI', 'AOO', 'DDD', 'DOO'],
  v: ['VVI', 'VOO', 'DDD', 'DOO']
}

/** その部屋の波高テストに使えるモード(測る部屋を感知するもの) */
export const SENSING_MODES: Record<Chamber, readonly Mode[]> = {
  a: ['AAI', 'DDD'],
  v: ['VVI', 'DDD']
}

/** 心房の後に房室遅延をおいて心室を刺激するモードか */
export function isDual(mode: Mode): boolean {
  return mode === 'DDD' || mode === 'DOO' || mode === 'DDI'
}

/** そのモードが、その部屋を刺激するか */
export function pacesChamber(mode: Mode, chamber: Chamber): boolean {
  return mode === 'DDI' || TEST_MODES[chamber].includes(mode)
}

/** 画面に出すモードの名前。レート応答が働いていれば R を付ける(DDDR など) */
export function modeLabel(mode: Mode, rateResponse: boolean): string {
  return rateResponse ? `${mode}R` : mode
}
