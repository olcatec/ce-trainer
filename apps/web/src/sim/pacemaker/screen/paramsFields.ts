/**
 * 恒久の設定の画面の項目。分類(モードとレート・出力と感度・AV と不応期・レート応答・モードスイッチ・心室ペーシング抑制・
 * PMT の対策)ごとに並べる。
 * 心房リードが無ければ、心房の項目とモードスイッチは出さない
 */
import { formatMillivolts, formatPulseWidth, formatVolts } from '../format'
import {
  MODES,
  SINGLE_CHAMBER_MODES,
  type Mode,
  type SettingsChange,
  type View,
  type VpMin
} from '../types'
import { SETTING_RANGES } from '../settingRanges'
import type { Translate } from './actions'
import { fieldKit, type Field } from './fieldKit'

const _VP_MIN: readonly VpMin[] = ['off', 'av_search', 'atrial_priority']

/** modeTabWidth: モードの選択肢 1 つの幅(縦画面では 7 つを狭い幅に収める) */
export function buildFields(
  view: View,
  t: Translate,
  onChange: () => void,
  options: { modeTabWidth?: number } = {}
): Field[] {
  const modes: readonly Mode[] = view.has_a_lead ? MODES : SINGLE_CHAMBER_MODES
  const perMinute = (value: number) => t('{value} /分', { value })
  const millis = (value: number) => `${value} ms`
  const { number, choice } = fieldKit(view.permanent, onChange)
  const onOff = [t('オフ'), t('オン')]
  const thresholds = [t('低い'), t('やや低い'), t('中'), t('やや高い'), t('高い')]
  const fields: Field[] = [
    choice(
      'mode',
      'mode',
      t('モード'),
      [...modes],
      x => Math.max(0, modes.indexOf(x.mode)),
      i => modes[i],
      options.modeTabWidth ?? 84
    ),
    number('lower_rate_bpm', 'mode', t('下限レート'), SETTING_RANGES.lower_rate_bpm, perMinute),
    number(
      'upper_rate_bpm',
      'mode',
      t('上限トラッキングレート'),
      SETTING_RANGES.upper_rate_bpm,
      perMinute
    ),
    number(
      'a_amplitude_cv',
      'output',
      t('心房 出力'),
      SETTING_RANGES.a_amplitude_cv,
      formatVolts,
      'A '
    ),
    number(
      'a_pulse_width_us',
      'output',
      t('心房 パルス幅'),
      SETTING_RANGES.a_pulse_width_us,
      formatPulseWidth,
      'A '
    ),
    number(
      'a_sensitivity_uv',
      'output',
      t('心房 感度'),
      SETTING_RANGES.a_sensitivity_uv,
      formatMillivolts,
      'A '
    ),
    number(
      'v_amplitude_cv',
      'output',
      t('心室 出力'),
      SETTING_RANGES.v_amplitude_cv,
      formatVolts,
      'V '
    ),
    number(
      'v_pulse_width_us',
      'output',
      t('心室 パルス幅'),
      SETTING_RANGES.v_pulse_width_us,
      formatPulseWidth,
      'V '
    ),
    number(
      'v_sensitivity_uv',
      'output',
      t('心室 感度'),
      SETTING_RANGES.v_sensitivity_uv,
      formatMillivolts,
      'V '
    ),
    number(
      'av_delay_ms',
      'timing',
      t('AV ディレイ(心房ペース後)'),
      SETTING_RANGES.av_delay_ms,
      millis
    ),
    number(
      'pv_delay_ms',
      'timing',
      t('PV ディレイ(心房センス後)'),
      SETTING_RANGES.pv_delay_ms,
      millis
    ),
    number('pvarp_ms', 'timing', t('PVARP'), SETTING_RANGES.pvarp_ms, millis),
    number(
      'pvab_ms',
      'timing',
      t('PVAB(心室の後の心房ブランキング)'),
      SETTING_RANGES.pvab_ms,
      millis
    ),
    number('vrp_ms', 'timing', t('心室不応期(VRP)'), SETTING_RANGES.vrp_ms, millis),
    number('arp_ms', 'timing', t('心房不応期(ARP)'), SETTING_RANGES.arp_ms, millis),
    choice(
      'rate_response',
      'rate',
      t('レート応答'),
      onOff,
      x => Number(x.rate_response),
      i => i === 1
    ),
    number(
      'max_sensor_rate_bpm',
      'rate',
      t('最大センサーレート'),
      SETTING_RANGES.max_sensor_rate_bpm,
      perMinute
    ),
    choice(
      'activity_threshold',
      'rate',
      t('活動の閾値'),
      thresholds,
      x => x.activity_threshold - 1,
      i => i + 1,
      84
    ),
    number('response_factor', 'rate', t('反応の強さ'), SETTING_RANGES.response_factor, String),
    number('reaction_time_s', 'rate', t('反応時間'), SETTING_RANGES.reaction_time_s, value =>
      t('{value} 秒', { value })
    ),
    number('recovery_time_min', 'rate', t('回復時間'), SETTING_RANGES.recovery_time_min, value =>
      t('{value} 分', { value })
    ),
    choice(
      'mode_switch',
      'switch',
      t('オートモードスイッチ'),
      onOff,
      x => Number(x.mode_switch),
      i => i === 1
    ),
    number(
      'ams_detect_rate_bpm',
      'switch',
      t('検出レート(心房)'),
      SETTING_RANGES.ams_detect_rate_bpm,
      perMinute
    ),
    number(
      'ams_base_rate_bpm',
      'switch',
      t('モードスイッチ中の下限レート'),
      SETTING_RANGES.ams_base_rate_bpm,
      perMinute
    ),
    choice(
      'vp_min',
      'vpmin',
      t('心室ペーシング抑制'),
      [t('オフ'), t('AV 延長サーチ'), t('心房優先')],
      x => _VP_MIN.indexOf(x.vp_min),
      i => _VP_MIN[i],
      140
    ),
    number(
      'av_search_extended_ms',
      'vpmin',
      t('延ばした AV ディレイ'),
      SETTING_RANGES.av_search_extended_ms,
      millis
    ),
    number(
      'av_search_interval_beats',
      'vpmin',
      t('探す間隔'),
      SETTING_RANGES.av_search_interval_beats,
      value => t('{value} 拍', { value })
    ),
    number(
      'ap_check_interval_s',
      'vpmin',
      t('心房優先を試す間隔'),
      SETTING_RANGES.ap_check_interval_s,
      value => t('{value} 秒', { value })
    ),
    choice(
      'pvc_response',
      'pmt',
      t('PVC 応答'),
      onOff,
      x => Number(x.pvc_response),
      i => i === 1
    ),
    choice(
      'pmt_intervention',
      'pmt',
      t('PMT の停止'),
      onOff,
      x => Number(x.pmt_intervention),
      i => i === 1
    )
  ]
  // 心房リードが無ければ、心房に関わる項目は出さない
  const atrialOnly: (keyof SettingsChange)[] = [
    'upper_rate_bpm',
    'av_delay_ms',
    'pv_delay_ms',
    'pvarp_ms',
    'pvab_ms',
    'arp_ms'
  ]
  return fields.filter(
    field =>
      view.has_a_lead ||
      (field.prefix !== 'A ' &&
        field.category !== 'switch' &&
        field.category !== 'vpmin' &&
        field.category !== 'pmt' &&
        !atrialOnly.includes(field.key))
  )
}
