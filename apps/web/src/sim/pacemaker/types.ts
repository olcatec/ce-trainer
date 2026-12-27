/**
 * コア(crates/sim-pacemaker)とやり取りする JSON の型。
 * いまは手書き。コアの型から生成するようになったら置き換える。
 * 単位は名前の末尾: _ms(1 ms)・_cv(0.01 V)・_us(1 µs)・_uv(1 µV)・_ohm(1 Ω)
 */
import type { Rhythm } from './metrics'
import type { Mode, VpMin } from './modes'
import type { HeartPatch, LeadPatch } from './scenarioDoc'

export * from './metrics'
export * from './modes'

export type Chamber = 'a' | 'v'

/** premature は心室期外収縮(エンジン 0.11.0) */
export type VOrigin = 'conducted' | 'escape' | 'paced' | 'fusion' | 'premature'

export type PaceOutcome =
  'capture' | 'fusion' | 'pseudofusion' | 'no_capture_refractory' | 'no_capture_subthreshold'

/** 閾値テストの指定。テストの間だけ、モード・レート・房室遅延と、測る部屋の出力を置き換える */
export interface TestParams {
  chamber: Chamber
  /** テストの間のモード */
  mode: Mode
  rate_bpm: number
  /** テストの間の房室遅延(DDD・DOO のときだけ使う) */
  av_delay_ms: number
  start_amplitude_cv: number
  pulse_width_us: number
  step_cv: number
  beats_per_step: number
}

/** 波高(感度)テストの指定。テストの間だけ、モード・レート・房室遅延を置き換えて自己の拍を出す */
export interface SensingParams {
  chamber: Chamber
  mode: Mode
  rate_bpm: number
  av_delay_ms: number
}

/** 恒久の設定のうち、画面から変えられる項目。書いた項目だけが変わる */
export type SettingsChange = Partial<Omit<Settings, 'v_blank_ms' | 'a_blank_ms'>>

export type Command =
  | ({ type: 'start_threshold_test' } & TestParams)
  | { type: 'stop_threshold_test' }
  | { type: 'report_threshold'; chamber: Chamber; amplitude_cv: number }
  | ({ type: 'program' } & SettingsChange)
  | ({ type: 'start_sensing_test' } & SensingParams)
  | { type: 'stop_sensing_test' }
  | ({ type: 'report_rhythm' } & Rhythm)
  /** 患者の活動(0: 安静・1: 歩行・2: 速歩)。レート応答の確かめに使う */
  | { type: 'set_activity'; level: number }
  /** 心臓の設定の一部を変える(エピソードの保存波形・バーチャルペースメーカプログラマの心臓のパネル) */
  | ({ type: 'patch_heart' } & HeartPatch)
  /** リードの性質を変える(バーチャルペースメーカプログラマの心臓のパネル。エンジン 0.11.0) */
  | ({ type: 'patch_lead' } & LeadPatch)

/** 心房の興奮のもと(エンジン 0.11.0) */
export type AtrialSource = 'sinus' | 'paced' | 'fibrillation' | 'retrograde'
/** 心房の興奮が房室結節でどうなったか(エンジン 0.11.0。busy は前の興奮がまだ通っている・none は逆行性) */
export type AvOutcome = 'conducted' | 'blocked' | 'busy' | 'none'

/** `pace` の `outcome` は正解なので、プレイ中の画面には出さない */
export type SimEvent =
  /** 心房の興奮と房室結節での行方(バーチャルペースメーカプログラマの刺激伝導系の絵だけが使う) */
  | {
      type: 'atrial_activation'
      tick: number
      source: AtrialSource
      av: AvOutcome
      /** 心室へ着く刻み(伝わるときだけ) */
      av_due?: number
    }
  | { type: 'beat'; tick: number; chamber: Chamber; origin?: VOrigin }
  | {
      type: 'pace'
      tick: number
      chamber: Chamber
      amplitude_cv: number
      pulse_width_us: number
      outcome: PaceOutcome
    }
  | { type: 'sense'; tick: number; chamber: Chamber; refractory: boolean }
  | {
      type: 'test_started'
      tick: number
      chamber: Chamber
      mode: Mode
      rate_bpm: number
      amplitude_cv: number
      pulse_width_us: number
    }
  | { type: 'test_step'; tick: number; chamber: Chamber; amplitude_cv: number }
  | { type: 'test_stopped'; tick: number }
  | { type: 'threshold_reported'; tick: number; chamber: Chamber; amplitude_cv: number }
  | { type: 'settings_changed'; tick: number }
  | { type: 'sensing_test_started'; tick: number; chamber: Chamber; mode: Mode; rate_bpm: number }
  | { type: 'sensing_measured'; tick: number; chamber: Chamber; amplitude_uv: number }
  | { type: 'sensing_test_stopped'; tick: number; chamber: Chamber; measured_uv?: number }
  | { type: 'rhythm_reported'; tick: number }
  | { type: 'mode_switch'; tick: number; active: boolean }
  | { type: 'vp_min_state'; tick: number; av_extended: boolean; atrial_priority: boolean }

export interface Settings {
  mode: Mode
  lower_rate_bpm: number
  av_delay_ms: number
  a_amplitude_cv: number
  a_pulse_width_us: number
  a_sensitivity_uv: number
  v_amplitude_cv: number
  v_pulse_width_us: number
  v_sensitivity_uv: number
  vrp_ms: number
  v_blank_ms: number
  pvarp_ms: number
  /** 心室の出来事の後の心房のブランキング(PVAB。エンジン 0.10.0) */
  pvab_ms: number
  arp_ms: number
  a_blank_ms: number
  upper_rate_bpm: number
  /** PV ディレイ(心房を感知してから心室を刺激するまで) */
  pv_delay_ms: number
  rate_response: boolean
  max_sensor_rate_bpm: number
  /** 活動の閾値(1: 低い〜5: 高い) */
  activity_threshold: number
  /** 反応の強さ(1〜16) */
  response_factor: number
  reaction_time_s: number
  recovery_time_min: number
  /** オートモードスイッチ */
  mode_switch: boolean
  /** PVC 応答: PVC の後だけ PVARP を 400 ms に延ばす(エンジン 0.11.0) */
  pvc_response: boolean
  /** PMT の停止: AS に追従した上限レートの VP が 8 拍続いたら、次の VP の後の PVARP を 400 ms に延ばす(エンジン 0.11.0) */
  pmt_intervention: boolean
  ams_detect_rate_bpm: number
  /** モードスイッチ中の下限レート */
  ams_base_rate_bpm: number
  /** 心室ペーシング抑制 */
  vp_min: VpMin
  /** AV 延長サーチ型: 延ばした AV ディレイ */
  av_search_extended_ms: number
  /** AV 延長サーチ型: この数の心室の拍ごとに延ばして探す */
  av_search_interval_beats: number
  /** 心房優先型: DDD に切り替えてから、心房優先に戻して確かめるまでの時間(秒) */
  ap_check_interval_s: number
}

/** いま有効な設定(テスト中は一時の設定) */
export interface Output {
  mode: Mode
  rate_bpm: number
  av_delay_ms: number
  pv_delay_ms: number
  /** レート応答が働いているか(テスト中は働かない) */
  rate_response: boolean
  /** モードスイッチで DDI に切り替わっているか */
  mode_switched: boolean
  /** 心室ペーシング抑制(AV 延長サーチ型)で AV ディレイを延ばしているか */
  av_extended: boolean
  /** 心室ペーシング抑制(心房優先型)で心房優先(ADI)になっているか */
  atrial_priority: boolean
  a_amplitude_cv: number
  a_pulse_width_us: number
  v_amplitude_cv: number
  v_pulse_width_us: number
}

export interface ThresholdTest {
  params: TestParams
  amplitude_cv: number
  paces_in_step: number
  started_tick: number
}

export interface SensingTest {
  params: SensingParams
  started_tick: number
  /** ここまでに測った自己の拍の数 */
  beats: number
}

/** 画面に出す状態(正解は含まない) */
export interface View {
  tick: number
  permanent: Settings
  output: Output
  test: ThresholdTest | null
  sensing: SensingTest | null
  has_a_lead: boolean
  a_impedance_ohm: number | null
  v_impedance_ohm: number
  reported_a_threshold_cv: number | null
  reported_v_threshold_cv: number | null
  /** 保存した閾値を測ったパルス幅(µs) */
  reported_a_pulse_width_us: number | null
  reported_v_pulse_width_us: number | null
  measured_a_uv: number | null
  measured_v_uv: number | null
  reported_rhythm: Rhythm | null
  /** 患者の活動(0: 安静・1: 歩行・2: 速歩) */
  activity: number
}

/** 1 回のステップの結果 */
export interface StepResult {
  tick: number
  events: SimEvent[]
  /** 1 刻みにつき `channels` 個の値(体表心電図・心房・心室。単位 mV) */
  samples: Float32Array
}
