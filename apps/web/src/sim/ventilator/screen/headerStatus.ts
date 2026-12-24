/**
 * 呼吸器の画面の上の段に出す「手技中」と「バックアップ」の印(PixiJS に依らない。header.ts が描く)。
 * 手技中は、ホールド・P0.1 の測定(view.maneuver)と、時間のかかる機器の外の操作(view.bedside。吸引・聴診・
 * 胸の動き・点検・直す)。バックアップは、無呼吸のときのバックアップ換気が働いている間(view.backup)。
 * PC は長い文、スマホは右上のボタンを押しのけないように短い文で出す
 */
import type { MessageKey } from '@/i18n'
import type { View } from '../types'

export interface StatusLabel {
  /** PC の文 */
  long: MessageKey
  /** スマホの文(幅が狭いので短く) */
  short: MessageKey
}

export interface HeaderStatus {
  /** 進んでいる手技(無ければ null。ホールド・P0.1 を機器の外の操作より先に出す) */
  procedure: StatusLabel | null
  /** バックアップ換気が働いている */
  backup: StatusLabel | null
}

const _MANEUVER: Record<string, StatusLabel> = {
  insp_hold: { long: '吸気ホールド中', short: 'ホールド中' },
  exp_hold: { long: '呼気ホールド中', short: 'ホールド中' },
  p01: { long: 'P0.1 測定中', short: 'P0.1 測定中' }
}

const _BACKUP: StatusLabel = { long: 'バックアップ換気', short: 'バックアップ' }

/** 進んでいる機器の外の操作の文(すぐ終わる操作は view.bedside に残らないので出ない) */
function _bedside(action: Record<string, unknown> | undefined): StatusLabel | null {
  switch (action?.['type']) {
    case 'suction':
      return { long: '吸引中', short: '吸引中' }
    case 'examine':
      return action['exam'] === 'chest_motion'
        ? { long: '胸の動きを観察中', short: '観察中' }
        : { long: '聴診中', short: '聴診中' }
    case 'inspect':
      return { long: '点検中', short: '点検中' }
    case 'fix':
      return { long: '直している', short: '直している' }
    default:
      return null
  }
}

export function headerStatus(view: Pick<View, 'maneuver' | 'bedside' | 'backup'>): HeaderStatus {
  const maneuver = view.maneuver !== null ? (_MANEUVER[view.maneuver] ?? null) : null
  return {
    procedure: maneuver ?? _bedside(view.bedside?.action),
    backup: view.backup ? _BACKUP : null
  }
}
