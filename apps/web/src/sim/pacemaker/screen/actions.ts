import type { MessageKey } from '@/i18n'
import type { EpisodeTrace } from '../episodes'
import type { Chamber, Rhythm, SensingParams, SettingsChange, TestParams } from '../types'

/** キャンバスの中の操作が呼ぶもの */
export interface ScreenActions {
  program(change: SettingsChange): void
  startTest(params: TestParams): void
  stopTest(): void
  /** 閾値を保存する */
  report(chamber: Chamber, amplitudeCv: number): void
  startSensing(params: SensingParams): void
  stopSensing(): void
  /** 見分けた所見(自己調律と機器・リードの問題)を記録する */
  reportRhythm(rhythm: Rhythm): void
  /** テストを止めて、緊急 VVI の設定にする(無ければ帯に緊急 VVI を出さない。バーチャルペースメーカプログラマ) */
  emergency?(): void
  /** 患者の活動(0: 安静・1: 歩行・2: 速歩)。レート応答の確かめに使う */
  setActivity(level: number): void
  /** 患者のダイアログ(顔と、安静・歩行・速歩)を開く */
  openPatient(): void
  /** index 番目のエピソードの保存波形を作る(同じコアを早回しする。episodes.ts) */
  recordEpisode(index: number): Promise<EpisodeTrace>
  /** 0 で一時停止。1 が実時間 */
  setSpeed(speed: number): void
  /** ペーパースピード(mm/s)を変えた(バーチャルペースメーカプログラマだけ。縦と横の波形をそろえる) */
  setPaperSpeed?(mmPerSecond: number): void
  /** 画面の縮尺(実寸)を合わせるダイアログを開く(バーチャルペースメーカプログラマだけ) */
  openScreenScale?(): void
  /** いまの状態のリンクを共有する(バーチャルペースメーカプログラマだけ。2D の帯の「共有」) */
  share?(): void
  finish(): void
  /** ホームの「チェックを終える」のボタンの文言を替える(バーチャルペースメーカプログラマは「心臓を初めに戻す」) */
  finishLabel?: MessageKey
}

export type Translate = (key: MessageKey, params?: Record<string, string | number>) => string
