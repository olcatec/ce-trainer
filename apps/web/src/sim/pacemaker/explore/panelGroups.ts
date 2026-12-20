/**
 * 心臓の状態のパネルの分類(2026-12-20 オーナー決定: 「設定」と同じく、分類の一覧から 1 画面を開く)。
 * 一覧には、分類ごとにいまの値の要約と、正常(もとのシナリオ)と違うかを出す
 */
import type { MessageKey } from '@/i18n'
import type { Translate } from '../screen/actions'
import {
  baseState,
  thresholdCv,
  type HeartState,
  type LeadState,
  type VirtualState
} from './heartState'

export type PanelGroup = 'preset' | 'sinus' | 'av' | 'pvc' | 'escape' | 'leadA' | 'leadV'

export const PANEL_GROUPS: readonly { id: PanelGroup; label: MessageKey }[] = [
  { id: 'preset', label: 'プリセット' },
  { id: 'sinus', label: '洞結節・心房' },
  { id: 'av', label: '房室伝導' },
  { id: 'pvc', label: '心室期外収縮' },
  { id: 'escape', label: '補充調律・室房伝導・不応期' },
  { id: 'leadA', label: '心房リード' },
  { id: 'leadV', label: '心室リード' }
]

/** 心房リードの無い形では、心房リードの分類を出さない */
export function panelGroups(hasALead: boolean): readonly { id: PanelGroup; label: MessageKey }[] {
  return PANEL_GROUPS.filter(group => hasALead || group.id !== 'leadA')
}

/** 分類の中で、いま効いている心臓の項目(使っていない項目は、正常と比べない) */
function _heartKeys(group: PanelGroup, h: HeartState): (keyof HeartState)[] {
  switch (group) {
    case 'sinus':
      if (h.rhythm !== 'sinus') return ['rhythm']
      return [
        'rhythm',
        'sinusRate',
        'activeRate',
        'pauseEvery',
        ...(h.pauseEvery > 0 ? (['pauseMs'] as const) : [])
      ]
    case 'av':
      return [
        'avBlock',
        ...(h.avBlock !== 'complete' ? (['avConductionMs'] as const) : []),
        ...(h.avBlock === 'wenckebach' || h.avBlock === 'mobitz2' ? (['blockEvery'] as const) : []),
        ...(h.avBlock === 'wenckebach' ? (['wenckebachIncrementMs'] as const) : []),
        ...(h.rhythm === 'af' ? (['avNodeErpMs'] as const) : [])
      ]
    case 'pvc':
      return [
        'pvcMode',
        ...(h.pvcMode === 'every' ? (['pvcEvery'] as const) : []),
        ...(h.pvcMode === 'random' ? (['pvcPercent'] as const) : []),
        ...(h.pvcMode !== 'none' ? (['pvcCouplingMs'] as const) : [])
      ]
    case 'escape':
      return ['escapeRate', 'vaConductionMs', 'aErpMs', 'vErpMs']
    default:
      return []
  }
}

/** リードの分類で、いま効いている項目 */
function _leadKeys(chamber: 'a' | 'v', lead: LeadState): (keyof LeadState)[] {
  const common: (keyof LeadState)[] = [
    'rheobaseNa',
    'impedanceOhm',
    'waveUv',
    'intermittentPercent'
  ]
  if (chamber === 'a')
    return [...common, 'farFieldUv', ...(lead.farFieldUv > 0 ? (['farFieldDelayMs'] as const) : [])]
  return [...common, 'tWaveUv', 'crosstalkUv', 'pvcWaveUv']
}

const _BASE = baseState()

/** 分類の値が、正常(もとのシナリオ)と違うか。プリセットの分類は値を持たないので false */
export function groupDiffers(group: PanelGroup, state: VirtualState): boolean {
  if (group === 'preset') return false
  if (group === 'leadA' || group === 'leadV') {
    const chamber = group === 'leadA' ? 'a' : 'v'
    const lead = state.leads[chamber]
    return _leadKeys(chamber, lead).some(key => lead[key] !== _BASE.leads[chamber][key])
  }
  const heart = state.heart
  return _heartKeys(group, heart).some(key => heart[key] !== _BASE.heart[key])
}

const _volts = (lead: LeadState) => (thresholdCv(lead) / 100).toFixed(2)
const _mv = (uv: number) => String(Math.round(uv / 100) / 10)

/** 一覧に出す、分類のいまの値の要約。プリセットの分類は presetLabel(訳したもの)を出す */
export function groupSummary(
  group: PanelGroup,
  state: VirtualState,
  t: Translate,
  presetLabel = ''
): string {
  const h = state.heart
  const join = (parts: string[]) => parts.filter(Boolean).join(' ・ ')
  switch (group) {
    case 'preset':
      return presetLabel || t('なし')
    case 'sinus':
      if (h.rhythm === 'af') return t('心房細動')
      if (h.rhythm === 'arrest') return t('洞停止(洞結節が興奮しない)')
      return join([
        t('洞調律 {rate} /分', { rate: h.sinusRate }),
        h.activeRate === 0 ? t('速歩で上がらない') : '',
        h.pauseEvery > 0 ? t('洞停止 {count} 拍ごと', { count: h.pauseEvery }) : ''
      ])
    case 'av':
      switch (h.avBlock) {
        case 'complete':
          return t('完全房室ブロック')
        case 'wenckebach':
          return t('Wenckebach ・ {count} 拍に 1 拍抜ける', { count: h.blockEvery })
        case 'mobitz2':
          return t('Mobitz II ・ {count} 拍に 1 拍抜ける', { count: h.blockEvery })
        default:
          return t('ブロックなし ・ {value} ms', { value: h.avConductionMs })
      }
    case 'pvc':
      switch (h.pvcMode) {
        case 'every':
          return join([
            h.pvcEvery === 2
              ? t('二段脈')
              : h.pvcEvery === 3
                ? t('三段脈')
                : t('{count} 拍ごと', { count: h.pvcEvery }),
            t('連結期 {value} ms', { value: h.pvcCouplingMs })
          ])
        case 'random':
          return join([
            t('拍の {value} %', { value: h.pvcPercent }),
            t('連結期 {value} ms', { value: h.pvcCouplingMs })
          ])
        default:
          return t('なし')
      }
    case 'escape':
      return join([
        h.escapeRate > 0 ? t('補充 {rate} /分', { rate: h.escapeRate }) : t('補充なし'),
        h.vaConductionMs > 0
          ? t('室房伝導 {value} ms', { value: h.vaConductionMs })
          : t('室房伝導なし')
      ])
    case 'leadA':
      return join([
        t('閾値 {value} V', { value: _volts(state.leads.a) }),
        t('P 波 {value} mV', { value: _mv(state.leads.a.waveUv) })
      ])
    case 'leadV':
      return join([
        t('閾値 {value} V', { value: _volts(state.leads.v) }),
        t('R 波 {value} mV', { value: _mv(state.leads.v.waveUv) })
      ])
  }
}
