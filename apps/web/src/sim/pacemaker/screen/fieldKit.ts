/** 設定の画面の項目の型と、作り方(増減つきの値・選択肢) */
import type { Container } from 'pixi.js'
import type { Settings, SettingsChange } from '../types'
import { Choice } from './choice'
import { Stepper } from './stepper'

export type Category = 'mode' | 'output' | 'timing' | 'rate' | 'switch' | 'vpmin' | 'pmt'

/** 増減つきの値と選択肢の、共通の口 */
export interface Control extends Container {
  readonly value: number
  setValue(value: number): void
  setPending(pending: boolean, note?: string): void
  setEnabled(enabled: boolean): void
}

export interface Field {
  key: keyof SettingsChange
  category: Category
  title: string
  control: Control
  /** 部屋の印(変更の一覧で頭に付ける) */
  prefix: string
  format(value: number): string
  /** 設定から、画面で扱う数にする */
  read(settings: Settings): number
  /** 画面の数から、送る値にする */
  write(value: number): SettingsChange[keyof SettingsChange]
}

export const FIELD_WIDTH = 200
type Range = readonly [min: number, max: number, step: number]

/** いまの設定 `s` から始まる項目を作る道具。`onChange` は値を変えたとき */
export function fieldKit(s: Settings, onChange: () => void) {
  const number = (
    key: keyof SettingsChange,
    category: Category,
    title: string,
    range: Range,
    format: (value: number) => string,
    prefix = ''
  ): Field => {
    const read = (settings: Settings) => Number(settings[key])
    const control = new Stepper({
      title,
      width: FIELD_WIDTH,
      value: read(s),
      min: range[0],
      max: range[1],
      step: range[2],
      format,
      onChange
    })
    return { key, category, title, control, prefix, format, read, write: value => value }
  }
  const choice = (
    key: keyof SettingsChange,
    category: Category,
    title: string,
    labels: string[],
    read: (settings: Settings) => number,
    write: (value: number) => SettingsChange[keyof SettingsChange],
    tabWidth = 96
  ): Field => {
    const control = new Choice({ title, labels, tabWidth, value: read(s), onChange })
    const format = (value: number) => labels[value] ?? ''
    return { key, category, title, control, prefix: '', format, read, write }
  }
  return { number, choice }
}
