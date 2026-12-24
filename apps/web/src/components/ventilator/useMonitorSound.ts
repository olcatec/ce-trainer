/**
 * 生体情報モニタのアラームの音(共通の部品の MonitorAlarmSound)。初めは切っておき、ゲームの帯のスイッチで入れる
 * (オーナー決定 2026-12-14。入れるのは利用者の操作の中で。ブラウザの自動再生の決まり)。
 * 鳴らすのはモニタのアラーム(monitorAlarmsOf)のいちばん高い優先度だけ。呼吸器のアラームは鳴らさない
 */
import { onBeforeUnmount, ref } from 'vue'
import type { Translate } from '@/i18n'
import { MonitorAlarmSound, topAlarmOf } from '@/sim/shared/monitor'
import { monitorAlarmsOf } from '@/sim/ventilator/monitorAdapter'
import type { View } from '@/sim/ventilator/types'

export function useMonitorSound(t: Translate) {
  const enabled = ref(false)
  let _sound: MonitorAlarmSound | null = null

  /** スイッチ(クリックの中で呼ぶ) */
  function toggle(): void {
    _sound ??= new MonitorAlarmSound()
    enabled.value = !enabled.value
    _sound.setEnabled(enabled.value)
  }

  /** いまのモニタのアラームに合わせて鳴らす・止める */
  function update(view: View | null): void {
    if (!_sound) return
    const top = view ? topAlarmOf(monitorAlarmsOf(view, t)) : null
    _sound.play(top?.priority ?? null)
  }

  function stop(): void {
    _sound?.stop()
  }

  onBeforeUnmount(() => {
    _sound?.dispose()
    _sound = null
  })

  return { enabled, toggle, update, stop }
}
