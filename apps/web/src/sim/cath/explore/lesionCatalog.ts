/**
 * 「冠動脈を作って学ぶ」で置ける病変の種類(2026-12-16 オーナー決定: 区域の番号 → 種類を選んで置く。
 * 種類は全部を展開してカテゴリごとに並べる。長さ・区域の中の位置・偏心は選ばせず、置くたびにランダム)。
 * 値と組み合わせの規則は調整の画面と同じ(lab/lesionControls.ts の normalizeLesion・collateralRoute)。
 * 長さの幅は症例(cases/cath)の値に合わせた(狭窄 6〜12 mm・CTO 15〜25 mm・SCAD 2 型は 20 mm を超える)
 */
import type { MessageKey } from '@/i18n'
import type { Dominance } from '../coronaryCore'
import { collateralRoute, NEW_CTO, normalizeLesion } from '../lab/lesionControls'
import type { Calcification, CtoSpec, Dissection, LesionSpec, Morphology } from '../lesionSpec'
import {
  CALCIFICATION_LABELS,
  DISSECTION_LABELS,
  MORPHOLOGY_LABELS,
  THROMBUS_LABELS
} from './lesionLabels'

/** 種類ごとに決まる部分(区域・位置・長さ・偏心を除く) */
type LesionCore = Omit<LesionSpec, 'segment' | 'position_pct' | 'length_dmm' | 'eccentricity_pct'>

export interface LesionPreset {
  id: string
  /** 選択肢の文言(i18n のキー。数字だけのものは text) */
  label?: MessageKey
  text?: string
  core: LesionCore
  /** 長さの幅(0.1 mm) */
  length: readonly [number, number]
  /** 偏心の上限(%。閉塞は 0) */
  eccentricity: number
}

export interface LesionCategory {
  label: MessageKey
  presets: LesionPreset[]
}

const SHORT = [60, 120] as const
const stenosis = (severity: number, extra: Partial<LesionCore> = {}): LesionCore => ({
  kind: 'stenosis',
  severity_pct: severity,
  ...extra
})
const occlusion = (extra: Partial<LesionCore> = {}): LesionCore => ({
  kind: 'acute_occlusion',
  severity_pct: 100,
  ...extra
})
const cto = (spec: Partial<CtoSpec>, collaterals: boolean): LesionCore => ({
  kind: 'cto',
  severity_pct: 100,
  // 側副血行路の道は置くときに区域・優位の型で決める(collaterals に印だけ入れる)
  cto: { ...NEW_CTO, ...spec, collaterals: collaterals ? [_COLLATERAL_MARK] : [] }
})
const _COLLATERAL_MARK = {
  kind: 'septal',
  donor: '',
  recipient: '',
  werner_cc: 1,
  rentrop: 3
} as const

const label = <T>(list: { value: T; label: MessageKey }[], value: T): MessageKey =>
  list.find(item => item.value === value)!.label

/** 解離の狭窄度(NHLBI F・SCAD 4 は閉塞) */
const DISSECTION_SEVERITY: Record<Dissection, number> = {
  nhlbi_a: 50,
  nhlbi_b: 50,
  nhlbi_c: 50,
  nhlbi_d: 75,
  nhlbi_e: 90,
  nhlbi_f: 100,
  scad1: 50,
  scad2a: 75,
  scad2b: 75,
  scad3: 75,
  scad4: 100
}
const DISSECTION_LENGTH: Partial<Record<Dissection, readonly [number, number]>> = {
  scad1: [100, 180],
  scad2a: [250, 300],
  scad2b: [250, 300],
  scad3: [100, 180],
  scad4: [150, 250]
}
const dissection = (value: Dissection): LesionPreset => ({
  id: `dissection-${value}`,
  label: label(DISSECTION_LABELS, value),
  core:
    DISSECTION_SEVERITY[value] === 100
      ? occlusion({ dissection: value })
      : stenosis(DISSECTION_SEVERITY[value], { dissection: value }),
  length: DISSECTION_LENGTH[value] ?? SHORT,
  eccentricity: DISSECTION_SEVERITY[value] === 100 ? 0 : 40
})

export const LESION_CATEGORIES: LesionCategory[] = [
  {
    label: '狭窄',
    presets: [25, 50, 75, 90, 99].map(severity => ({
      id: `stenosis-${severity}`,
      text: `${severity} %`,
      core: stenosis(severity),
      length: SHORT,
      eccentricity: 60
    }))
  },
  {
    label: '内腔の形(75 %)',
    presets: (['irregular', 'ulcerated', 'overhanging', 'multiple'] as Morphology[]).map(
      morphology => ({
        id: `morphology-${morphology}`,
        label: label(MORPHOLOGY_LABELS, morphology),
        core: stenosis(75, { morphology }),
        length: SHORT,
        eccentricity: 60
      })
    )
  },
  {
    label: '石灰化(75 %)',
    presets: (['mild', 'severe'] as Calcification[]).map(calcification => ({
      id: `calcification-${calcification}`,
      label: label(CALCIFICATION_LABELS, calcification),
      core: stenosis(75, { calcification }),
      length: SHORT,
      eccentricity: 60
    }))
  },
  {
    label: '血栓(TIMI)',
    presets: [1, 2, 3, 4, 5].map(thrombus => ({
      id: `thrombus-${thrombus}`,
      label: label(THROMBUS_LABELS, thrombus),
      core:
        thrombus >= 5 ? occlusion({ thrombus }) : stenosis(thrombus >= 4 ? 90 : 75, { thrombus }),
      length: SHORT,
      eccentricity: thrombus >= 5 ? 0 : 40
    }))
  },
  {
    label: '解離(NHLBI)',
    presets: (
      ['nhlbi_a', 'nhlbi_b', 'nhlbi_c', 'nhlbi_d', 'nhlbi_e', 'nhlbi_f'] as Dissection[]
    ).map(dissection)
  },
  {
    label: '特発性冠動脈解離(SCAD)',
    presets: (['scad1', 'scad2a', 'scad2b', 'scad3', 'scad4'] as Dissection[]).map(dissection)
  },
  {
    label: '閉塞',
    presets: [
      {
        id: 'occlusion-acute',
        label: '急性の閉塞',
        core: occlusion(),
        length: SHORT,
        eccentricity: 0
      },
      {
        id: 'cto-tapered',
        label: 'CTO 先細りの断端・側副あり',
        core: cto({ stump: 'tapered' }, true),
        length: [150, 250],
        eccentricity: 0
      },
      {
        id: 'cto-blunt',
        label: 'CTO 切れた断端・高度の石灰化・側副あり',
        core: cto({ stump: 'blunt', calcification: 'severe' }, true),
        length: [150, 250],
        eccentricity: 0
      },
      {
        id: 'cto-bridging',
        label: 'CTO ブリッジ側副',
        core: cto({ stump: 'tapered', bridging: 3 }, false),
        length: [150, 250],
        eccentricity: 0
      },
      {
        id: 'cto-none',
        label: 'CTO 側副なし',
        core: cto({ stump: 'tapered' }, false),
        length: [150, 250],
        eccentricity: 0
      }
    ]
  }
]

export const LESION_PRESETS: LesionPreset[] = LESION_CATEGORIES.flatMap(
  category => category.presets
)

/** 区域の中の位置の幅(%。区域の端に寄りすぎない) */
const POSITION: readonly [number, number] = [20, 80]

const _between = (random: () => number, [low, high]: readonly [number, number], step: number) =>
  Math.round((low + random() * (high - low)) / step) * step

/** 回旋枝・対角枝の CTO の側副は心外膜、ほかは中隔(調整の画面の既定と同じ考え) */
function _route(segment: string): 'septal' | 'epicardial' {
  return ['9', '10', '11', '12', '13', '14', '15'].includes(segment) ? 'epicardial' : 'septal'
}

/**
 * 区域に、選んだ種類の病変を作る。区域の中の位置・長さ・偏心はランダム。
 * CTO の側副血行路は区域と優位の型で道を決める(走行を変えたときは fitLesions が引き直す)
 */
export function buildLesion(
  preset: LesionPreset,
  segment: string,
  dominance: Dominance,
  random: () => number = Math.random
): LesionSpec {
  const { cto: ctoCore, ...core } = preset.core
  const lesion: LesionSpec = {
    ...core,
    segment,
    position_pct: _between(random, POSITION, 5),
    length_dmm: _between(random, preset.length, 10),
    eccentricity_pct: _between(random, [0, preset.eccentricity], 10)
  }
  if (ctoCore) {
    const collaterals = ctoCore.collaterals.length
      ? [collateralRoute(_route(segment), segment, dominance, 1, 3)]
      : []
    lesion.cto = { ...ctoCore, collaterals }
  }
  return normalizeLesion(lesion, {})
}

/** 病変の種類の見分け(位置・長さ・偏心・側副の道を除く) */
function _signature(lesion: LesionCore): string {
  const c = lesion.cto
  return JSON.stringify([
    lesion.kind,
    lesion.severity_pct,
    lesion.morphology ?? 'smooth',
    lesion.calcification ?? 'none',
    lesion.thrombus ?? 0,
    lesion.dissection ?? '',
    c ? [c.stump, c.calcification, c.bridging, c.collaterals.length > 0] : null
  ])
}
const _BY_SIGNATURE = new Map(
  LESION_PRESETS.map(preset => [
    _signature(
      normalizeLesion(
        { ...preset.core, segment: '7', position_pct: 50, length_dmm: 80, eccentricity_pct: 0 },
        {}
      )
    ),
    preset
  ])
)

/** 病変がどの種類か(リンクの古い指定などで、どれにも当たらなければ null) */
export function presetOf(lesion: LesionSpec): LesionPreset | null {
  return _BY_SIGNATURE.get(_signature(lesion)) ?? null
}
