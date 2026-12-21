/**
 * バーチャルペースメーカプログラマのもとのシナリオ(2026-12-19 オーナー決定)。
 * 心臓は正常(洞調律 70 /分・房室伝導 160 ms・補充調律 40 /分)、心房・心室のリードとも正常、機器は DDD 60/130。
 * 心臓のパネルとプリセットは、ここから走らせたまま patch_heart・patch_lead・program で変える(エンジン 0.11.0)。
 * 値はペースメーカマスターの症例(pm-021 など)の正常のリードに合わせた
 */

/** 機器の初めの設定(プリセットが変えた項目を戻すときにも使う) */
export const BASE_DEVICE = {
  mode: 'DDD',
  lower_rate_bpm: 60,
  upper_rate_bpm: 130,
  av_delay_ms: 200,
  pv_delay_ms: 180,
  pvarp_ms: 250,
  pvab_ms: 100,
  vrp_ms: 300,
  v_blank_ms: 30,
  a_amplitude_cv: 350,
  a_pulse_width_us: 400,
  a_sensitivity_uv: 500,
  v_amplitude_cv: 350,
  v_pulse_width_us: 400,
  v_sensitivity_uv: 2000,
  mode_switch: true,
  rate_response: false
} as const

export type BaseDeviceKey = keyof typeof BASE_DEVICE

/**
 * シナリオに書かず、コアの既定の値で始まる機器の設定。プログラマの「設定を変える」で変えられるので、
 * プリセットを押したときはここに戻す(コアの初めの値と同じことをテストで確かめる)
 */
export const PROGRAM_DEFAULTS = {
  arp_ms: 250,
  max_sensor_rate_bpm: 120,
  activity_threshold: 3,
  response_factor: 8,
  reaction_time_s: 30,
  recovery_time_min: 5,
  ams_detect_rate_bpm: 170,
  ams_base_rate_bpm: 70,
  vp_min: 'off',
  av_search_extended_ms: 300,
  av_search_interval_beats: 32,
  ap_check_interval_s: 60,
  pvc_response: false,
  pmt_intervention: false
} as const

export type ProgramDefaultKey = keyof typeof PROGRAM_DEFAULTS

/** もとの心臓(コアの単位) */
export const BASE_HEART = {
  sinus_cycle_ms: 857,
  a_erp_ms: 200,
  av_block: 'none',
  av_conduction_ms: 160,
  v_erp_ms: 250,
  escape_cycle_ms: 1500,
  overdrive_suppression_ms: 1000,
  fusion_window_ms: 40,
  pseudofusion_window_ms: 40,
  atrial_rhythm: 'sinus',
  af_cycle_ms: [150, 250],
  av_node_erp_ms: 400,
  block_every: 2,
  wenckebach_increment_ms: 40,
  // 何拍ごとに止まるかは書かない(止まらない)。止まる長さは、パネルの初めの値と同じにしておく
  sinus_pause_ms: 3000,
  sinus_cycle_active_ms: 500
} as const

/** もとのリード(コアの単位)。閾値はどちらも 0.4 ms で 0.62 V */
export const BASE_LEADS = {
  a: {
    rheobase_na: 729_166,
    chronaxie_us: 300,
    capture_band_cv: 0,
    p_wave_uv: 2500,
    far_field_delay_ms: 30,
    impedance_ohm: 480
  },
  v: {
    rheobase_na: 583_333,
    chronaxie_us: 300,
    capture_band_cv: 0,
    r_wave_uv: 9000,
    impedance_ohm: 600
  }
} as const

/** 推移の欄(プログラマのホーム)に出す、変わらない測定値 */
const _flatTrend = (threshold: number, sensing: number, impedance: number) => ({
  threshold_cv: [threshold, threshold, threshold],
  sensing_uv: [sensing, sensing, sensing],
  impedance_ohm: [impedance, impedance, impedance]
})

/** コアに渡すシナリオの JSON */
export function baseScenarioJson(): string {
  return JSON.stringify({
    id: 'virtual',
    version: 1,
    sim: 'pacemaker',
    debrief: {
      diagnosis: 'バーチャルペースメーカプログラマ',
      explanation: '心臓のパネルで心臓とリードを変えて、波形の変化を見ます。'
    },
    history: {
      battery: {
        implanted_months_ago: 12,
        magnet_rate_bpm: 100,
        remaining_months: 120,
        status: 'ok',
        voltage_cv: 280
      },
      counters: { ap_vp: 5, ap_vs: 20, as_vp: 5, as_vs: 70 },
      episodes: [],
      leads: { a: _flatTrend(62, 2500, 480), v: _flatTrend(62, 9000, 600) }
    },
    heart: BASE_HEART,
    leads: BASE_LEADS,
    device: BASE_DEVICE,
    rubric: {
      version: 1,
      threshold_tolerance_cv: 0,
      max_pause_ms: 3000,
      safety_margin_percent: [200, 300]
    }
  })
}
