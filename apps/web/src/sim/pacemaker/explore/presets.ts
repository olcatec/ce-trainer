/**
 * バーチャルペースメーカーのプリセット(2026-12-19 オーナー決定: 新しい一覧・値は既存の 29 症例から)。
 * 押すと、もとのシナリオの状態に戻してから、ここに書いた項目だけを当てる(重ねがけしない)。
 * 機器の設定(device)と患者の活動(activity)も、現象を見せるのに要るものだけ変える。
 * 文言と値は公開の前にオーナーが監修する(docs/review/virtual-pacemaker.md)
 */
import type { MessageKey } from '@/i18n'
import type { SettingsChange } from '../types'
import {
  BASE_DEVICE,
  PROGRAM_DEFAULTS,
  type BaseDeviceKey,
  type ProgramDefaultKey
} from './baseScenario'
import {
  baseState,
  rheobaseFor,
  type HeartState,
  type LeadState,
  type VirtualState
} from './heartState'

export type PresetGroup = 'condition' | 'event'

/** 病態・事象の中の分類(2026-12-20 オーナー指示: 並べるだけでは見にくいので、分類で段落を切る) */
export type PresetCategory =
  | 'sinus'
  | 'atrial'
  | 'av-block'
  | 'ectopy'
  | 'lead'
  | 'undersensing'
  | 'oversensing'
  | 'va'
  | 'timing'

/** 分類の並びと名前。プリセットの画面はこの順に、分類ごとの枠で出す */
export const PRESET_CATEGORIES: readonly {
  id: PresetCategory
  group: PresetGroup
  label: MessageKey
}[] = [
  { id: 'sinus', group: 'condition', label: '洞結節' },
  { id: 'atrial', group: 'condition', label: '心房細動・心房頻拍' },
  { id: 'av-block', group: 'condition', label: '房室ブロック' },
  { id: 'ectopy', group: 'condition', label: '期外収縮' },
  { id: 'lead', group: 'event', label: '捕捉・リードの不具合' },
  { id: 'undersensing', group: 'event', label: 'アンダーセンシング' },
  { id: 'oversensing', group: 'event', label: 'オーバーセンシング' },
  { id: 'va', group: 'event', label: '室房伝導と PMT' },
  { id: 'timing', group: 'event', label: 'ペースメーカーのタイミング' }
]

export interface Preset {
  id: string
  group: PresetGroup
  category: PresetCategory
  label: MessageKey
  /** 波形のどこを見るか */
  note: MessageKey
  /** 値をとった症例 */
  source: string | null
  heart?: Partial<HeartState>
  leads?: { a?: Partial<LeadState>; v?: Partial<LeadState> }
  device?: Partial<Record<BaseDeviceKey | ProgramDefaultKey, string | number | boolean>>
  /** 患者の活動(0: 安静・1: 歩行・2: 速歩)。書かなければ安静 */
  activity?: number
}

export const PRESETS: readonly Preset[] = [
  // ── 病態(調律・伝導)
  {
    id: 'normal',
    group: 'condition',
    category: 'sinus',
    label: '正常洞調律',
    note: '洞調律が房室結節を通って伝わり、心房も心室も感知だけ(AS–VS)。刺激は出ません。',
    source: null
  },
  {
    id: 'sinus-brady',
    group: 'condition',
    category: 'sinus',
    label: '洞徐脈',
    note: '洞結節が 40 /分と遅いので、下限レート 60 /分で心房を刺激し、自己の伝導で心室が続きます(AP–VS)。',
    source: 'pm-002',
    heart: { sinusRate: 40, avConductionMs: 180 }
  },
  {
    id: 'sinus-arrest',
    group: 'condition',
    category: 'sinus',
    label: '洞停止',
    note: '6 拍ごとに洞結節が 3.5 秒止まり、その間を心房の刺激が補います(AS–VS の中に AP–VS)。',
    source: 'pm-007',
    heart: { sinusRate: 67, pauseEvery: 6, pauseMs: 3500, avConductionMs: 170 }
  },
  {
    id: 'chronotropic',
    group: 'condition',
    category: 'sinus',
    label: '変時性不全',
    note: '速歩でも洞結節のレートが上がりません。レート応答がオフなので、ペースメーカーも上げません。',
    source: 'pm-020',
    heart: { sinusRate: 55, activeRate: 0, avConductionMs: 180 },
    device: { lower_rate_bpm: 50, av_delay_ms: 220, pv_delay_ms: 200 },
    activity: 2
  },
  {
    id: 'slow-af',
    group: 'condition',
    category: 'atrial',
    label: '徐脈性心房細動',
    note: '規則的な P 波が無く f 波が続き、心室への伝導は不規則で遅い。長い間隔に心室の刺激が入ります(VVI)。',
    source: 'pm-004',
    heart: { rhythm: 'af', avNodeErpMs: 1200, avConductionMs: 120, escapeRate: 30 },
    device: { mode: 'VVI' }
  },
  {
    id: 'af-mode-switch',
    group: 'condition',
    category: 'atrial',
    label: '心房細動とモードスイッチ',
    note: '速い f 波を数えてモードスイッチが働き、心房を追従しない DDI で心室を刺激します。',
    source: 'pm-028',
    heart: { rhythm: 'af', avBlock: 'complete', escapeRate: 33 },
    leads: { a: { waveUv: 1200, rheobaseNa: 857_142, impedanceOhm: 500 } }
  },
  {
    id: 'atrial-tachycardia',
    group: 'condition',
    category: 'atrial',
    label: '心房頻拍とモードスイッチ',
    note: '心房が約 180 /分。上限レートで追従した後、モードスイッチで DDI に切り替わります。',
    source: 'pm-019',
    heart: { sinusRate: 182, avBlock: 'complete', escapeRate: 33 },
    leads: { a: { waveUv: 1800 } }
  },
  {
    id: 'first-degree',
    group: 'condition',
    category: 'av-block',
    label: '1 度房室ブロック',
    note: '房室伝導が 280 ms と長く、PV ディレイ(180 ms)の方が先に来るので、心室を刺激します(AS–VP)。',
    source: 'pm-024',
    heart: { avConductionMs: 280 }
  },
  {
    id: 'wenckebach',
    group: 'condition',
    category: 'av-block',
    label: 'Wenckebach 型の 2 度房室ブロック',
    note: 'PR が 160 → 200 → 240 ms と延び、4 拍目が伝わらない。抜けた拍は PV ディレイ 250 ms で心室を刺激します。',
    source: 'pm-006',
    heart: {
      avBlock: 'wenckebach',
      avConductionMs: 160,
      blockEvery: 4,
      wenckebachIncrementMs: 40,
      escapeRate: 30
    },
    device: { lower_rate_bpm: 50, av_delay_ms: 250, pv_delay_ms: 250 }
  },
  {
    id: 'mobitz2',
    group: 'condition',
    category: 'av-block',
    label: 'Mobitz II 型の 2 度房室ブロック',
    note: 'PR は 180 ms のまま変わらず、5 拍に 1 拍が突然伝わらない。抜けた拍で心室を刺激します。',
    source: 'pm-027',
    heart: { avBlock: 'mobitz2', avConductionMs: 180, blockEvery: 5, escapeRate: 30 },
    device: { lower_rate_bpm: 50, av_delay_ms: 280, pv_delay_ms: 250 }
  },
  {
    id: 'two-to-one',
    group: 'condition',
    category: 'av-block',
    label: '2:1 房室ブロック',
    note: '心房 2 拍に 1 拍だけ伝わります。伝わった拍は感知(AS–VS)、伝わらない拍は刺激(AS–VP)が交互に出ます。',
    source: 'pm-005',
    heart: {
      sinusRate: 80,
      avBlock: 'mobitz2',
      avConductionMs: 180,
      blockEvery: 2,
      escapeRate: 33
    },
    device: { av_delay_ms: 250, pv_delay_ms: 250 }
  },
  {
    id: 'cavb',
    group: 'condition',
    category: 'av-block',
    label: '完全房室ブロック(補充調律あり)',
    note: 'P 波と QRS が無関係。心房を感知して心室を刺激し(AS–VP)、補充調律(40 /分)は刺激で抑えられています。',
    source: 'pm-001',
    heart: { sinusRate: 75, avBlock: 'complete', escapeRate: 40 }
  },
  {
    id: 'cavb-dependent',
    group: 'condition',
    category: 'av-block',
    label: '完全房室ブロック(補充調律なし)',
    note: '補充調律が無く、心室はペースメーカーに頼り切っています。心室の捕捉が切れると心停止になります。',
    source: 'pm-003',
    heart: { sinusRate: 75, avBlock: 'complete', escapeRate: 0 }
  },
  {
    id: 'pvc-bigeminy',
    group: 'condition',
    category: 'ectopy',
    label: '心室期外収縮(二段脈)',
    note: '2 拍に 1 拍が心室期外収縮(PVC。連結期 450 ms)で、幅の広い QRS になります。PVC の後の P 波は房室結節に残った隠れた伝導で伝わりません。',
    source: null,
    heart: { pvcMode: 'every', pvcEvery: 2, pvcCouplingMs: 450 }
  },
  // ── 事象(リード・センシング・機能)
  {
    id: 'threshold-rise',
    group: 'event',
    category: 'lead',
    label: '閾値の上昇(捕捉不全)',
    note: '心室の閾値が 4.0 V に上がり、出力 3.5 V では捕捉しません。刺激の後に QRS が続かず、補充調律が出ます。',
    source: 'pm-008',
    heart: { sinusRate: 73, avBlock: 'complete', escapeRate: 30 },
    leads: { v: { rheobaseNa: rheobaseFor(4.0, 670), impedanceOhm: 670, waveUv: 7000 } }
  },
  {
    id: 'dislodgement',
    group: 'event',
    category: 'lead',
    label: '心房リードの位置ずれ',
    note: '心房の閾値が高く(約 7 V)捕捉せず、P 波も 0.4 mV と小さくて感知できません(捕捉不全と感知不全)。',
    source: 'pm-009',
    heart: { sinusRate: 52, avConductionMs: 180 },
    leads: { a: { rheobaseNa: 9_523_809, impedanceOhm: 420, waveUv: 400 } },
    device: { av_delay_ms: 200 }
  },
  {
    id: 'lead-fracture',
    group: 'event',
    category: 'lead',
    label: 'リード断線',
    note: 'リード抵抗が 2800 Ω に上がり、刺激の 35 % が届きません(間欠的な捕捉不全)。',
    source: 'pm-010',
    heart: { sinusRate: 71, avBlock: 'complete', escapeRate: 40 },
    leads: { v: { impedanceOhm: 2800, intermittentPercent: 35, waveUv: 6500 } }
  },
  {
    id: 'insulation-failure',
    group: 'event',
    category: 'lead',
    label: 'リード絶縁不良',
    note: 'リード抵抗が 180 Ω に下がり、電流が漏れて閾値が上がっています(約 2.6 V)。R 波も小さくなっています。',
    source: 'pm-011',
    heart: { avBlock: 'complete', sinusRate: 75, escapeRate: 33 },
    leads: { v: { impedanceOhm: 180, rheobaseNa: 8_333_333, waveUv: 4500 } }
  },
  {
    id: 'a-undersensing',
    group: 'event',
    category: 'undersensing',
    label: '心房のアンダーセンシング',
    note: 'P 波 0.35 mV が感度 0.5 mV に届かず、自己の P 波の後に心房の刺激が入ります(不応期で捕捉しない競合)。',
    source: 'pm-012',
    heart: { sinusRate: 80 },
    leads: { a: { waveUv: 350 } },
    device: { lower_rate_bpm: 70, av_delay_ms: 200 }
  },
  {
    id: 'v-undersensing',
    group: 'event',
    category: 'undersensing',
    label: '心室のアンダーセンシング',
    note: 'R 波 1.5 mV が感度 2.0 mV に届かず、自己の QRS の後に心室の刺激が入ります(VVI)。',
    source: 'pm-013',
    heart: { avConductionMs: 180 },
    leads: { v: { waveUv: 1500 } },
    device: { mode: 'VVI' }
  },
  {
    id: 'pvc-undersensing',
    group: 'event',
    category: 'undersensing',
    label: '心室期外収縮のアンダーセンシング',
    note: 'ふだんの QRS(9 mV)は感知しますが、心室期外収縮(PVC)は心室リードで 1.5 mV と小さく、感度 2.0 mV では感知しません。PVC の 350 ms 後に心室の刺激が入り、PVC の T 波に乗ります(VVI)。',
    source: 'pm-031',
    heart: {
      avConductionMs: 180,
      pvcMode: 'random',
      pvcPercent: 25,
      pvcCouplingMs: 650
    },
    leads: { v: { pvcWaveUv: 1500 } },
    device: { mode: 'VVI' }
  },
  {
    id: 't-wave-oversensing',
    group: 'event',
    category: 'oversensing',
    label: 'T 波のオーバーセンシング',
    note: '心室リードが T 波(1.5 mV)を感度 0.9 mV で拾い、心室の感知(VS)で次の刺激が遅れます。',
    source: 'pm-014',
    heart: { avBlock: 'complete', escapeRate: 27 },
    leads: { v: { tWaveUv: 1500, waveUv: 6000 } },
    device: { mode: 'VVI', v_sensitivity_uv: 900 }
  },
  {
    id: 'far-field',
    group: 'event',
    category: 'oversensing',
    label: '遠隔 R 波のオーバーセンシング',
    note: '心房リードが心室の興奮(遠隔 R 波)を PVAB の後に拾い、心房の拍として数えます(AR)。',
    source: 'pm-015',
    heart: { sinusRate: 92, avBlock: 'complete', escapeRate: 33 },
    leads: { a: { farFieldUv: 600, farFieldDelayMs: 120 } },
    device: { a_sensitivity_uv: 300, pvarp_ms: 150 }
  },
  {
    id: 'crosstalk',
    group: 'event',
    category: 'oversensing',
    label: 'クロストーク',
    note: '心房の刺激(5.0 V)を心室リードが拾い、セーフティペーシングで心房の刺激の 110 ms 後に心室を刺激します。',
    source: 'pm-029',
    heart: { sinusRate: 46, avBlock: 'complete', escapeRate: 0 },
    leads: { a: { rheobaseNa: 892_857 }, v: { crosstalkUv: 1800, waveUv: 8000 } },
    device: { a_amplitude_cv: 500, v_sensitivity_uv: 1000 }
  },
  {
    id: 'pmt',
    group: 'event',
    category: 'va',
    label: 'PMT(ペースメーカー起因性頻拍)',
    note: '5 拍ごとの心室期外収縮(PVC)が、房室結節を逆に通って心房へ戻ります(室房伝導 350 ms)。PVARP(275 ms)の後で感知されて心室を刺激し、その刺激がまた心房へ戻る輪が回ります。',
    source: 'pm-016',
    heart: {
      sinusRate: 55,
      avConductionMs: 220,
      vaConductionMs: 350,
      pvcMode: 'every',
      pvcEvery: 5,
      pvcCouplingMs: 600
    },
    device: { av_delay_ms: 200, pvarp_ms: 275, upper_rate_bpm: 120 }
  },
  {
    id: 'rnrvas',
    group: 'event',
    category: 'va',
    label: 'RNRVAS(反復性非リエントリー性室房同期)',
    note: '心室期外収縮(PVC)をきっかけに、心室の刺激が室房伝導(300 ms)で心房へ戻りますが、PVARP(350 ms)の中なので追従しません。次の心房の刺激は心房の不応期に当たって捕捉せず、また心室を刺激します。',
    source: 'pm-030',
    heart: {
      sinusRate: 50,
      avConductionMs: 320,
      vaConductionMs: 300,
      aErpMs: 280,
      pvcMode: 'every',
      pvcEvery: 5,
      pvcCouplingMs: 450
    },
    device: { lower_rate_bpm: 70, av_delay_ms: 300, pv_delay_ms: 280, pvarp_ms: 350 }
  },
  {
    id: 'pvc-response',
    group: 'event',
    category: 'va',
    label: 'PVC 応答(PMT を防ぐ)',
    note: '室房伝導(300 ms)のある心臓に心室期外収縮(PVC)が出ますが、PVC 応答で PVC の後だけ PVARP を 400 ms に延ばすので、逆行性の P 波を追従しません(AR)。プログラマで PVC 応答をオフにすると PMT が始まります。',
    source: 'pm-032',
    heart: {
      sinusRate: 57,
      avConductionMs: 250,
      vaConductionMs: 300,
      pvcMode: 'random',
      pvcPercent: 15,
      pvcCouplingMs: 550
    },
    device: {
      lower_rate_bpm: 50,
      pv_delay_ms: 150,
      pvarp_ms: 250,
      upper_rate_bpm: 130,
      pvc_response: true
    }
  },
  {
    id: 'va-conduction',
    group: 'event',
    category: 'va',
    label: 'VVI での室房伝導',
    note: '洞結節(55 /分)が下限レート(70 /分)より遅く、心室の刺激が続きます。刺激のたびに逆行性の P 波が出ます(心房と心室が同時に収縮する: ペースメーカー症候群の原因)。',
    source: 'pm-018',
    heart: { sinusRate: 55, avConductionMs: 200, vaConductionMs: 220 },
    device: { mode: 'VVI', lower_rate_bpm: 70 }
  },
  {
    id: 'fusion',
    group: 'event',
    category: 'timing',
    label: 'フュージョン',
    note: '自己の伝導(220 ms)と AV ディレイ(200 ms)が近く、刺激と自己の QRS が重なります。捕捉不全ではありません。',
    source: 'pm-021',
    heart: { sinusRate: 55, avConductionMs: 220 },
    device: { av_delay_ms: 200, pv_delay_ms: 180 }
  },
  {
    id: 'upper-rate',
    group: 'event',
    category: 'timing',
    label: '上限レートの動作(ペースメーカー Wenckebach)',
    note: '速歩で洞結節が上限レート(120 /分)を超え、PV ディレイが延びて、ときどき心房の拍を追従しません。',
    source: 'pm-022',
    heart: { sinusRate: 80, activeRate: 143, avBlock: 'complete', escapeRate: 33 },
    device: { upper_rate_bpm: 120 },
    activity: 2
  },
  {
    id: 'safety-pvc',
    group: 'event',
    category: 'timing',
    label: '心房の刺激の直後の心室期外収縮',
    note: '心房の刺激の直後に心室期外収縮(PVC)が重なると、クロストークと見分けられないので、心房の刺激の 110 ms 後に心室を刺激します(セーフティペーシング)。刺激は PVC の QRS に重なり(偽フュージョン)、正常の動作です。',
    source: 'pm-033',
    heart: {
      sinusRate: 45,
      avConductionMs: 260,
      pvcMode: 'random',
      pvcPercent: 25,
      pvcCouplingMs: 870
    }
  },
  {
    id: 'af-tracking',
    group: 'event',
    category: 'timing',
    label: 'モードスイッチ OFF での心房細動の追従',
    note: 'モードスイッチが切れているので、速い f 波に追従して心室を上限レート近くで刺激します。',
    source: 'pm-028',
    heart: { rhythm: 'af', avBlock: 'complete', escapeRate: 33 },
    leads: { a: { waveUv: 1200, rheobaseNa: 857_142, impedanceOhm: 500 } },
    device: { mode_switch: false }
  }
]

export const presetById = (id: string): Preset | undefined =>
  PRESETS.find(preset => preset.id === id)

/** プリセットを当てた心臓・リードの状態(もとの状態から) */
export function presetState(preset: Preset | undefined): VirtualState {
  const base = baseState()
  if (!preset) return base
  return {
    heart: { ...base.heart, ...preset.heart },
    leads: {
      a: { ...base.leads.a, ...preset.leads?.a },
      v: { ...base.leads.v, ...preset.leads?.v }
    }
  }
}

/**
 * プリセットを押したときの機器の設定。もとの設定(BASE_DEVICE と PROGRAM_DEFAULTS)にすべて戻し、
 * プリセットの項目を当てる(前のプリセットや利用者が変えた項目を残さない)。ブランキング(v_blank_ms)は送らない
 */
export function presetProgram(next: Preset | undefined): SettingsChange {
  const change: Record<string, unknown> = {
    ...BASE_DEVICE,
    ...PROGRAM_DEFAULTS,
    ...next?.device
  }
  delete change.v_blank_ms
  return change
}
