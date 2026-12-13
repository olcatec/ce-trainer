/**
 * 所見の選択肢と、症例の病変から決まる正解(区域の冠動脈・病変の所見)。
 * 病変の所見の正解は、責任病変の指定(石灰化・血栓・解離・内腔の形・側副血行路)から自動で決める
 */
import type { MessageKey } from '@/i18n'
import type { VesselName } from '../aortaCore'
import type { LesionSpec } from '../lesionSpec'

export type CoronaryName = 'rca' | 'lmt' | 'lad' | 'lcx'

/** 区域の選択肢(並べる順)。番号は AHA の分類 */
export const SEGMENT_GROUPS: { vessel: CoronaryName; label: MessageKey; segments: string[] }[] = [
  { vessel: 'rca', label: '右冠動脈', segments: ['1', '2', '3', '4AV', '4PD'] },
  { vessel: 'lmt', label: '左主幹部', segments: ['5'] },
  { vessel: 'lad', label: '左前下行枝', segments: ['6', '7', '8', '9', '10'] },
  { vessel: 'lcx', label: '左回旋枝', segments: ['11', '12', '13', '14', '15'] }
]

export function coronaryOf(segment: string): CoronaryName {
  return SEGMENT_GROUPS.find(group => group.segments.includes(segment))?.vessel ?? 'lad'
}

/** 区域が、どちらのカテーテルの造影で写るか */
export function injectedSide(segment: string): VesselName {
  return coronaryOf(segment) === 'rca' ? 'rca' : 'lca'
}

export function coronaryLabel(vessel: CoronaryName): MessageKey {
  return SEGMENT_GROUPS.find(group => group.vessel === vessel)!.label
}

export const FINDING_KEYS = [
  'calcification',
  'thrombus',
  'dissection',
  'irregular',
  'collaterals'
] as const
export type FindingKey = (typeof FINDING_KEYS)[number]

export const FINDING_LABELS: Record<FindingKey, MessageKey> = {
  calcification: '石灰化',
  thrombus: '血栓',
  dissection: '解離',
  irregular: '潰瘍・ふちの不整',
  collaterals: '側副血行路'
}

/** 見落としたときの、見つけ方の手がかり */
export const FINDING_HINTS: Record<FindingKey, MessageKey> = {
  calcification:
    '造影の前に、血管に沿って拍動で動く淡い線(高度なら平行な 2 本の線)を探しましょう。',
  thrombus: '内腔の中の、造影剤が抜けた丸い欠損を探しましょう。',
  dissection:
    '内腔の外に残る造影剤・二重の内腔・長く滑らかな狭窄(特発性冠動脈解離)を探しましょう。',
  irregular: '狭窄のふちのぎざぎざや、造影剤が入り込むくぼみを探しましょう。',
  collaterals: '閉塞の先が、反対側の冠動脈の造影で、遅れて逆向きに染まるかを見ましょう。'
}

const _IRREGULAR = new Set(['irregular', 'ulcerated', 'overhanging', 'multiple'])

/** 病変の指定から決まる、病変の所見の正解 */
export function lesionFindings(lesion: LesionSpec): FindingKey[] {
  const calcified =
    (lesion.calcification ?? 'none') !== 'none' || (lesion.cto?.calcification ?? 'none') !== 'none'
  const found: Record<FindingKey, boolean> = {
    calcification: calcified,
    thrombus: (lesion.thrombus ?? 0) >= 1,
    dissection: lesion.dissection !== undefined,
    irregular: _IRREGULAR.has(lesion.morphology ?? 'smooth'),
    collaterals: (lesion.cto?.collaterals ?? []).some(collateral => collateral.rentrop >= 1)
  }
  return FINDING_KEYS.filter(key => found[key])
}
