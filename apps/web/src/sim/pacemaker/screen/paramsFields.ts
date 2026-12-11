/**
 * 恒久の設定の画面の項目。分類(モードとレート・出力と感度・AV と不応期・レート応答・モードスイッチ)ごとに並べる。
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
import type { Translate } from './actions'
import { fieldKit, type Field } from './fieldKit'

const _VP_MIN: readonly VpMin[] = ['off', 'av_search', 'atrial_priority']

export function buildFields(view: View, t: Translate, onChange: () => void): Field[] {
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
      84
    ),
    number('lower_rate_bpm', 'mode', t('下限レート'), [30, 150, 5], perMinute),
    number('upper_rate_bpm', 'mode', t('上限トラッキングレート'), [80, 180, 5], perMinute),
    number('a_amplitude_cv', 'output', t('心房 出力'), [25, 750, 25], formatVolts, 'A '),
    number(
      'a_pulse_width_us',
      'output',
      t('心房 パルス幅'),
      [100, 1500, 100],
      formatPulseWidth,
      'A '
    ),
    number('a_sensitivity_uv', 'output', t('心房 感度'), [100, 5000, 50], formatMillivolts, 'A '),
    number('v_amplitude_cv', 'output', t('心室 出力'), [25, 750, 25], formatVolts, 'V '),
    number(
      'v_pulse_width_us',
      'output',
      t('心室 パルス幅'),
      [100, 1500, 100],
      formatPulseWidth,
      'V '
    ),
    number(
      'v_sensitivity_uv',
      'output',
      t('心室 感度'),
      [250, 10_000, 250],
      formatMillivolts,
      'V '
    ),
    number('av_delay_ms', 'timing', t('AV ディレイ(心房ペース後)'), [30, 350, 10], millis),
    number('pv_delay_ms', 'timing', t('PV ディレイ(心房センス後)'), [30, 350, 10], millis),
    number('pvarp_ms', 'timing', t('PVARP'), [150, 500, 10], millis),
    number('pvab_ms', 'timing', t('PVAB(心室の後の心房ブランキング)'), [10, 300, 10], millis),
    number('vrp_ms', 'timing', t('心室不応期(VRP)'), [150, 500, 10], millis),
    number('arp_ms', 'timing', t('心房不応期(ARP)'), [150, 500, 10], millis),
    choice(
      'rate_response',
      'rate',
      t('レート応答'),
      onOff,
      x => Number(x.rate_response),
      i => i === 1
    ),
    number('max_sensor_rate_bpm', 'rate', t('最大センサーレート'), [80, 180, 5], perMinute),
    choice(
      'activity_threshold',
      'rate',
      t('活動の閾値'),
      thresholds,
      x => x.activity_threshold - 1,
      i => i + 1,
      84
    ),
    number('response_factor', 'rate', t('反応の強さ'), [1, 16, 1], String),
    number('reaction_time_s', 'rate', t('反応時間'), [10, 60, 5], value =>
      t('{value} 秒', { value })
    ),
    number('recovery_time_min', 'rate', t('回復時間'), [1, 16, 1], value =>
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
    number('ams_detect_rate_bpm', 'switch', t('検出レート(心房)'), [120, 250, 5], perMinute),
    number(
      'ams_base_rate_bpm',
      'switch',
      t('モードスイッチ中の下限レート'),
      [30, 120, 5],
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
    number('av_search_extended_ms', 'vpmin', t('延ばした AV ディレイ'), [200, 450, 10], millis),
    number('av_search_interval_beats', 'vpmin', t('探す間隔'), [8, 256, 8], value =>
      t('{value} 拍', { value })
    ),
    number('ap_check_interval_s', 'vpmin', t('心房優先を試す間隔'), [30, 600, 30], value =>
      t('{value} 秒', { value })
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
        !atrialOnly.includes(field.key))
  )
}
