/** シナリオのうち、画面が使う部分(採点基準・機器の記録・終了した後の解説)。ビルドで検査済みの JSON を読む。 */
import type { DebriefFigures } from './figures'
import type { Rubric } from './judge'
import type { Chamber } from './types'

/** 心臓の設定の一部(書いた項目だけ変える) */
export interface HeartPatch {
  atrial_rhythm?: 'sinus' | 'af' | 'arrest'
  sinus_cycle_ms?: number
  escape_cycle_ms?: number
  av_node_erp_ms?: number
  af_cycle_ms?: [number, number]
  va_conduction_ms?: number
  // ここから下はエンジン 0.11.0(バーチャルペースメーカプログラマの心臓のパネル)。escape_cycle_ms・va_conduction_ms は 0 で「なし」
  av_block?: 'none' | 'wenckebach' | 'mobitz2' | 'complete'
  av_conduction_ms?: number
  block_every?: number
  wenckebach_increment_ms?: number
  a_erp_ms?: number
  v_erp_ms?: number
  /** 0 で洞停止なし */
  sinus_pause_every?: number
  sinus_pause_ms?: number
  /** 0 で活動に反応しない(変時性不全) */
  sinus_cycle_active_ms?: number
  overdrive_suppression_ms?: number
  /** 心室期外収縮: この数の心室の拍ごとに 1 つ。0 で N 拍ごとの PVC なし */
  pvc_every?: number
  /** 心室期外収縮: PVC でない心室の拍の後に出る確率(%)。0 でランダムの PVC なし */
  pvc_percent?: number
  /** 心室期外収縮の連結期(ms) */
  pvc_coupling_ms?: number
}

/** 走らせたままリードの性質を変える(エンジン 0.11.0)。T 波・遠隔 R 波・クロストークは 0 で消す */
export interface LeadPatch {
  chamber: 'a' | 'v'
  rheobase_na?: number
  chronaxie_us?: number
  impedance_ohm?: number
  p_wave_uv?: number
  r_wave_uv?: number
  t_wave_uv?: number
  far_field_uv?: number
  far_field_delay_ms?: number
  crosstalk_uv?: number
  intermittent_failure_percent?: number
  /** 心室期外収縮の波高(µV。心室リード) */
  pvc_r_wave_uv?: number
}

/** 終了した後の結果でだけ見せる。プレイ中の画面には出さない */
export interface Debrief {
  diagnosis: string
  explanation: string
  /** 症例のもとにした文献・資料 */
  references?: { title: string; url: string }[]
  /** 解説の図(模式図・タイミングの図・注釈つきの波形。figures.ts) */
  figures?: DebriefFigures
}

/** 植込みの設定のうち、解説のタイミングの図が使う項目 */
export interface DeviceTiming {
  mode: string
  lower_rate_bpm: number
  upper_rate_bpm?: number
  av_delay_ms?: number
  pv_delay_ms?: number
  pvarp_ms?: number
  pvab_ms?: number
  vrp_ms?: number
}

/** 自動測定の推移(古い順)。空なら、その測定は無い */
export interface LeadTrend {
  threshold_cv: number[]
  sensing_uv: number[]
  impedance_ohm: number[]
}

export type EpisodeKind = 'atrial_high_rate' | 'ventricular_high_rate'

/**
 * エピソードの保存波形の作り方。同じコアをこの症例の設定で早回しして作る(sim/pacemaker/episodes.ts)。
 * onset_s 秒目に during を当てる(発作の始まり)。onset_s が無ければ、記録の中で検出したところを始まりにする
 */
export interface EpisodeRecording {
  onset_s?: number
  length_s?: number
  end_s?: number
  activity?: number
  before?: HeartPatch
  during?: HeartPatch
  after?: HeartPatch
}

export interface Episode {
  days_ago: number
  kind: EpisodeKind
  rate_bpm: number
  duration_s: number
  recording?: EpisodeRecording
}

/** 機器が覚えている記録。インテロゲートの後のホームの画面に出す */
export interface DeviceHistory {
  battery: {
    voltage_cv: number
    /** 推定の残りの寿命(月) */
    remaining_months: number
    /** マグネットを当てたときの刺激のレート */
    magnet_rate_bpm: number
    /** ok: 交換の目安の前・eri: 交換の目安・eos: 寿命 */
    status: 'ok' | 'eri' | 'eos'
    implanted_months_ago: number
  }
  /** 前回のチェックからの刺激と感知の割合(%)。二腔は as_vs など 4 つ、単腔は vs・vp */
  counters: Partial<Record<'as_vs' | 'as_vp' | 'ap_vs' | 'ap_vp' | 'vs' | 'vp', number>>
  episodes: Episode[]
  leads: Partial<Record<Chamber, LeadTrend>>
}

export interface ScenarioDoc {
  debrief: Debrief
  rubric: Rubric
  /** 記録の無いシナリオでは null */
  history: DeviceHistory | null
  device: DeviceTiming
}

export function parseScenarioDoc(json: string): ScenarioDoc {
  const { debrief, rubric, history, device } = JSON.parse(json) as Partial<ScenarioDoc>
  if (
    !debrief ||
    typeof debrief.diagnosis !== 'string' ||
    typeof debrief.explanation !== 'string'
  ) {
    throw new Error('シナリオに解説がありません')
  }
  if (!rubric || !Array.isArray(rubric.safety_margin_percent)) {
    throw new Error('シナリオに採点基準がありません')
  }
  if (!device || typeof device.mode !== 'string')
    throw new Error('シナリオに植込みの設定がありません')
  return { debrief, rubric, history: history ?? null, device }
}
