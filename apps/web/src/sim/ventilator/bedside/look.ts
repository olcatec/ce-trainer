/**
 * ベッドサイドの 3D に描くものを、コアの view と症例から決める(描き方は three.js の側)。
 * - 患者の様子(`view.patient`)の段階を型にする(無い・壊れた値は落ち着いた既定にする)
 * - 回路の組み(気管チューブか NPPV のマスクか・加温加湿器か人工鼻か・マスクの種類)と、
 *   点検の前から見える異常(`view.visible`: 回路の水・外れた接続)。カフ圧・目詰まり・チューブの深さは入れない
 *   (docs/specs/ventilator-screen.md「ベッドサイドの 3D」・オーナー決定 2026-12-14)
 */
import type { Site, View } from '../types'

export type Consciousness = 'deep' | 'light' | 'awake'
export type Humidification = 'heated' | 'hme'
export type MaskKind = 'oronasal' | 'nasal' | 'full_face'
export type WaterLevel = 'low' | 'high'

/** 患者の人形の様子(段階はコアが決める。docs/specs/ventilator-screen.md「患者の様子の描き方」) */
export interface PatientLook {
  interface: 'tube' | 'mask'
  consciousness: Consciousness
  /** 吸気努力の強さ 0〜3 */
  effort: number
  accessory: boolean
  sweating: number
  cyanosis: number
  agitation: number
  maskLeak: number
}

/** 回路の組みと、目で見える異常 */
export interface CircuitSpec {
  interface: 'tube' | 'mask'
  humidification: Humidification
  mask: MaskKind
  /** 水がたまっている箇所(吸気の枝・呼気の枝・ウォータートラップ) */
  water: Partial<Record<Site, WaterLevel>>
  /** Y ピースとチューブ(マスク)の接続が外れている */
  disconnected: boolean
}

export const CALM_LOOK: PatientLook = {
  interface: 'tube',
  consciousness: 'deep',
  effort: 0,
  accessory: false,
  sweating: 0,
  cyanosis: 0,
  agitation: 0,
  maskLeak: 0
}

function _level(value: unknown, max: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(0, Math.round(value)))
    : 0
}

/** `view.patient` を読む(テスト肺など、無ければ null) */
export function patientLook(view: View | null): PatientLook | null {
  const raw = view?.patient
  if (!raw) return null
  const consciousness = raw.consciousness
  return {
    interface: raw.interface === 'mask' ? 'mask' : 'tube',
    consciousness: consciousness === 'light' || consciousness === 'awake' ? consciousness : 'deep',
    effort: _level(raw.effort, 3),
    accessory: raw.accessory === true,
    sweating: _level(raw.sweating, 2),
    cyanosis: _level(raw.cyanosis, 2),
    agitation: _level(raw.agitation, 2),
    maskLeak: _level(raw.mask_leak, 2)
  }
}

/**
 * 回路の組み。気道の確保は `view.patient.interface`(無ければ点検できる箇所にマスクがあるか)、
 * マスクの種類は確定した設定の `mask_type`、加湿は症例の `tube.humidifier.type`(呼び出す側が渡す。既定は加温加湿器)
 */
export function circuitSpec(view: View | null, humidification: Humidification): CircuitSpec {
  const maskCase =
    view?.patient?.interface === 'mask' ||
    (view?.patient == null && (view?.inspect_sites ?? []).includes('mask'))
  const maskType = view?.settings.mask_type
  const water: Partial<Record<Site, WaterLevel>> = {}
  for (const item of view?.visible.water ?? []) water[item.site] = item.level
  return {
    interface: maskCase ? 'mask' : 'tube',
    // マスクの症例は症例に加湿の書き込みが無いので、加温加湿器で描く
    humidification: maskCase ? 'heated' : humidification,
    mask: maskType === 'nasal' || maskType === 'full_face' ? maskType : 'oronasal',
    water,
    disconnected: (view?.visible.disconnected ?? []).includes('y_piece')
  }
}

/** 組みが変わったかを比べる鍵(変わったときだけ回路を作り直す) */
export function circuitKey(spec: CircuitSpec): string {
  const water = Object.entries(spec.water)
    .map(([site, level]) => `${site}:${level}`)
    .sort()
    .join(',')
  return [spec.interface, spec.humidification, spec.mask, water, spec.disconnected].join('|')
}

/** 症例の JSON から加湿の方法を読む(`tube.humidifier.type`。人工鼻は hme。無い・読めなければ加温加湿器) */
export function humidificationOf(scenarioJson: string): Humidification {
  try {
    const doc = JSON.parse(scenarioJson) as { tube?: { humidifier?: { type?: unknown } } }
    return doc.tube?.humidifier?.type === 'hme' ? 'hme' : 'heated'
  } catch {
    return 'heated'
  }
}
