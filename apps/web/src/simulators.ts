import { mdiHeartPulse, mdiLungs, mdiRadiologyBox } from '@quasar/extras/mdi-v7'
import type { MessageKey } from '@/i18n'

export type SimulatorId = 'pacemaker' | 'ventilator' | 'angio'
export type SimulatorStatus = 'open' | 'dev' | 'planned'

export interface SimulatorInfo {
  id: SimulatorId
  title: MessageKey
  audience: MessageKey
  summary: MessageKey
  status: SimulatorStatus
  icon: string
  /** 開けるようになったシミュレータだけが持つ */
  route?: string
}

/** 公開する順に並べる */
export const SIMULATORS: readonly SimulatorInfo[] = [
  {
    id: 'pacemaker',
    title: 'ペースメーカープログラマ',
    audience: 'ペースメーカーチェックを行う技士向け',
    summary:
      '心内心電図から調律と問題点を見分け、閾値・波高のテストと設定の変更を練習します。症例は開くまで分かりません。',
    status: 'open',
    icon: mdiHeartPulse,
    route: '/pacemaker'
  },
  {
    id: 'ventilator',
    title: '人工呼吸器',
    audience: '人工呼吸器の管理・RST に関わる技士向け',
    summary: '波形と数値を見て換気設定を変えます。コンプライアンスと気道抵抗から波形を計算します。',
    status: 'planned',
    icon: mdiLungs
  },
  {
    id: 'angio',
    title: 'アンギオ(IVUS・OCT)',
    audience: 'カテ室で働く技士向け',
    summary: '冠動脈の透視画像から狭窄の区域を答え、IVUS・OCT で計測と治療計画を行います。',
    status: 'planned',
    icon: mdiRadiologyBox
  }
]
