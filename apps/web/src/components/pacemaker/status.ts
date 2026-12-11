/** キャンバスの外に出す、読み上げ用のいまの状態(モード・出力・テスト中か) */
import type { Translate } from '@/i18n'
import { formatVolts } from '@/sim/pacemaker/format'
import { modeLabel, type View } from '@/sim/pacemaker/types'

export function statusText(view: View | null, t: Translate): string {
  if (!view) return ''
  const { output } = view
  return t('モード {mode}・出力 {amplitude}・{state}', {
    mode: modeLabel(output.mode, output.rate_response),
    amplitude: view.has_a_lead
      ? `A ${formatVolts(output.a_amplitude_cv)} / V ${formatVolts(output.v_amplitude_cv)}`
      : formatVolts(output.v_amplitude_cv),
    state: view.test || view.sensing ? t('テスト中') : t('通常')
  })
}
