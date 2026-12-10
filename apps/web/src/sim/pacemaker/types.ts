/**
 * コア(crates/sim-pacemaker)とやり取りする JSON の型。
 * いまは手書き。コアの型から生成するようになったら置き換える。
 * 単位は名前の末尾: _ms(1 ms)・_cv(0.01 V)・_us(1 µs)・_uv(1 µV)・_ohm(1 Ω)
 */
export type Chamber = 'a' | 'v'

/** AOO・VOO・DOO は非同期(自己の興奮を感知しない) */
export type Mode = 'AAI' | 'VVI' | 'DDD' | 'AOO' | 'VOO' | 'DOO'

/** 心房リードのある機種で選べるモード */
export const MODES: readonly Mode[] = ['AAI', 'VVI', 'DDD', 'AOO', 'VOO', 'DOO']

/** 心房リードの無い機種で選べるモード */
export const SINGLE_CHAMBER_MODES: readonly Mode[] = ['VVI', 'VOO']

/** その部屋の閾値テストに使えるモード(測る部屋を刺激するもの) */
export const TEST_MODES: Record<Chamber, readonly Mode[]> = {
  a: ['AAI', 'AOO', 'DDD', 'DOO'],
  v: ['VVI', 'VOO', 'DDD', 'DOO']
}

/** 心房の後に房室遅延をおいて心室を刺激するモードか */
export function isDual(mode: Mode): boolean {
  return mode === 'DDD' || mode === 'DOO'
}

/** そのモードが、その部屋を刺激するか */
export function pacesChamber(mode: Mode, chamber: Chamber): boolean {
  return TEST_MODES[chamber].includes(mode)
}

export type VOrigin = 'conducted' | 'escape' | 'paced' | 'fusion'

export type PaceOutcome =
  'capture' | 'fusion' | 'pseudofusion' | 'no_capture_refractory' | 'no_capture_subthreshold'

/** 閾値テストの指定。テストの間だけ、モード・レート・房室遅延と、測る部屋の出力を置き換える */
export interface TestParams {
  /** 閾値を測る部屋 */
  chamber: Chamber
  /** テストの間のモード */
  mode: Mode
  rate_bpm: number
  /** テストの間の房室遅延(DDD のときだけ使う) */
  av_delay_ms: number
  start_amplitude_cv: number
  pulse_width_us: number
  step_cv: number
  beats_per_step: number
}

/** 恒久の設定のうち、画面から変えられる項目。書いた項目だけが変わる */
export interface SettingsChange {
  mode?: Mode
  lower_rate_bpm?: number
  av_delay_ms?: number
  a_amplitude_cv?: number
  a_pulse_width_us?: number
  a_sensitivity_uv?: number
  v_amplitude_cv?: number
  v_pulse_width_us?: number
  v_sensitivity_uv?: number
}

export type Command =
  | ({ type: 'start_threshold_test' } & TestParams)
  | { type: 'stop_threshold_test' }
  | { type: 'report_threshold'; chamber: Chamber; amplitude_cv: number }
  | ({ type: 'program' } & SettingsChange)

/** `pace` の `outcome` は正解なので、プレイ中の画面には出さない */
export type SimEvent =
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
  arp_ms: number
  a_blank_ms: number
  upper_rate_bpm: number
}

/** いま有効な設定(テスト中は一時の設定) */
export interface Output {
  mode: Mode
  rate_bpm: number
  av_delay_ms: number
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

/** 画面に出す状態(正解は含まない) */
export interface View {
  tick: number
  permanent: Settings
  output: Output
  test: ThresholdTest | null
  has_a_lead: boolean
  a_impedance_ohm: number | null
  v_impedance_ohm: number
  reported_a_threshold_cv: number | null
  reported_v_threshold_cv: number | null
}

/** 1 つの部屋(リード)の指標 */
export interface ChamberMetrics {
  tests_run: number
  reported_threshold_cv: number | null
  true_threshold_cv: number | null
  test_pulse_width_us: number | null
  loss_of_capture_paces: number
  final_amplitude_cv: number
  final_pulse_width_us: number
  final_true_threshold_cv: number
}

/** 採点の材料になる生の指標 */
export interface Metrics {
  /** 心房リードが無ければ null */
  a: ChamberMetrics | null
  v: ChamberMetrics
  test_duration_ms: number
  longest_vv_interval_ms: number
  final_mode: Mode
}

export interface ReplayCore {
  seed: string
  commands: { tick: number; cmd: Command }[]
  end_tick: number
  checkpoints: { tick: number; state_hash: string }[]
}

export interface ReplayOutcome {
  metrics: Metrics
  state_hash: string
  checkpoints_match: boolean
}

/** 1 回のステップの結果 */
export interface StepResult {
  tick: number
  events: SimEvent[]
  /** 1 刻みにつき `channels` 個の値(体表心電図・心房・心室。単位 mV) */
  samples: Float32Array
}
