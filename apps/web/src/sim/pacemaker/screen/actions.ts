import type { MessageKey } from '@/i18n'
import type { Chamber, SettingsChange, TestParams } from '../types'

/** キャンバスの中の操作が呼ぶもの */
export interface ScreenActions {
  program(change: SettingsChange): void
  startTest(params: TestParams): void
  stopTest(): void
  report(chamber: Chamber, amplitudeCv: number): void
  /** テストを止めて、緊急 VVI の設定にする */
  emergency(): void
  /** 0 で一時停止。1 が実時間 */
  setSpeed(speed: number): void
  finish(): void
}

export type Translate = (key: MessageKey, params?: Record<string, string | number>) => string
