/** プレイ中の区画(VentStage.vue)の型。.vue から型を読むと lint の型の解決が効かないので、ここに置く */
import type { FrameMessage } from '@/sim/ventilator/protocol'
import type { SettingsSpec, View } from '@/sim/ventilator/types'

export type { BedsideView as VentTab } from '@/sim/ventilator/bedside/views'

/** 親(VentilatorPlay)から使う口 */
export interface StageApi {
  start(spec: SettingsSpec, channels: number, intervalMs: number, view: View): Promise<void>
  pushFrame(frame: FrameMessage): void
  setView(view: View): void
  stop(): void
  fit(): void
}
