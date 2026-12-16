/**
 * 調整の画面の、病変の選び方(選べる値と、組み合わせをそろえる規則・側副血行路の決まった道)。
 * 見え方の文献は docs/research/cath-lesions.md
 */
import type { Dominance } from '../coronaryCore'
import type {
  Calcification,
  CollateralSpec,
  CtoSpec,
  Dissection,
  LesionSpec,
  Morphology
} from '../lesionSpec'

export const SEVERITIES = [0, 25, 50, 75, 90, 99, 100]

export const MORPHOLOGIES: { value: Morphology; label: string }[] = [
  { value: 'smooth', label: '滑らか(I 型)' },
  { value: 'irregular', label: '不整(II 型)' },
  { value: 'ulcerated', label: '潰瘍' },
  { value: 'overhanging', label: '張り出した縁' },
  { value: 'multiple', label: '多発の不整(III 型)' }
]

export const CALCIFICATIONS: { value: Calcification; label: string }[] = [
  { value: 'none', label: 'なし' },
  { value: 'mild', label: '中等度(動くと見える)' },
  { value: 'severe', label: '高度(tram track)' }
]

export const THROMBI = [
  { value: 0, label: 'なし' },
  { value: 1, label: '1 疑い(かすみ)' },
  { value: 2, label: '2 径の 1/2 以下' },
  { value: 3, label: '3 径の 1/2〜2 倍' },
  { value: 4, label: '4 径の 2 倍以上' },
  { value: 5, label: '5 閉塞' }
]

export const DISSECTIONS: { value: Dissection | ''; label: string }[] = [
  { value: '', label: 'なし' },
  { value: 'nhlbi_a', label: 'NHLBI A 透亮線' },
  { value: 'nhlbi_b', label: 'NHLBI B 二重の内腔' },
  { value: 'nhlbi_c', label: 'NHLBI C 外への残り' },
  { value: 'nhlbi_d', label: 'NHLBI D らせん' },
  { value: 'nhlbi_e', label: 'NHLBI E 残る欠損' },
  { value: 'nhlbi_f', label: 'NHLBI F 閉塞' },
  { value: 'scad1', label: 'SCAD 1 複数の内腔' },
  { value: 'scad2a', label: 'SCAD 2A 長い狭窄' },
  { value: 'scad2b', label: 'SCAD 2B 先まで' },
  { value: 'scad3', label: 'SCAD 3 限局' },
  { value: 'scad4', label: 'SCAD 4 閉塞' }
]

export type CollateralRoute = 'none' | 'septal' | 'epicardial'

export const NEW_LESION: LesionSpec = {
  segment: '7',
  kind: 'stenosis',
  position_pct: 50,
  severity_pct: 75,
  length_dmm: 80,
  eccentricity_pct: 0
}

export const NEW_CTO: CtoSpec = {
  stump: 'tapered',
  calcification: 'mild',
  bend_gt45: false,
  bridging: 0,
  collaterals: []
}

const LEFT = new Set(['5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15'])
const LAD = new Set(['6', '7', '8', '9', '10'])

/** 閉塞する(100 % にする)血栓・解離か */
function _blocks(lesion: LesionSpec): boolean {
  return (
    (lesion.thrombus ?? 0) >= 5 || lesion.dissection === 'nhlbi_f' || lesion.dissection === 'scad4'
  )
}

/**
 * 変えた後の病変を、そろった組み合わせにする: 閉塞する血栓・解離は 100 %、100 % は急性の閉塞か CTO、
 * CTO には血栓・解離を付けず、CTO の指定を持つ
 */
export function normalizeLesion(next: LesionSpec, change: Partial<LesionSpec>): LesionSpec {
  const lesion = { ...next }
  if (_blocks(lesion) && ('thrombus' in change || 'dissection' in change)) lesion.severity_pct = 100
  if (lesion.severity_pct < 100) {
    lesion.kind = 'stenosis'
    if (_blocks(lesion)) {
      lesion.dissection = undefined
      if ((lesion.thrombus ?? 0) >= 5) lesion.thrombus = 4
    }
  } else if (lesion.kind === 'stenosis' || _blocks(lesion)) lesion.kind = 'acute_occlusion'
  if (lesion.kind === 'cto') {
    lesion.cto = lesion.cto ?? { ...NEW_CTO }
    lesion.thrombus = 0
    lesion.dissection = undefined
  } else lesion.cto = undefined
  return lesion
}

/**
 * 閉塞した区域へ来る、よくある側副血行路(供血する区域と受ける区域)。
 * 前下行枝へは後下行枝から(中隔・心尖を回る心外膜)、対角枝へは前下行枝の先から、左主幹部へは右冠動脈から、
 * 右冠動脈へは前下行枝の中隔枝か回旋枝から、回旋枝へは右冠動脈から
 */
export function collateralRoute(
  route: Exclude<CollateralRoute, 'none'>,
  segment: string,
  dominance: Dominance,
  werner: number,
  rentrop: number
): CollateralSpec {
  const pda = dominance === 'left' ? '15' : '4PD'
  let donor: string
  let recipient: string
  if (segment === '9' || segment === '10') {
    // 対角枝へは前下行枝の先から(閉塞の先は対角枝の中だけ)
    donor = '8'
    recipient = segment
  } else if (LAD.has(segment)) {
    donor = pda
    recipient = segment === '6' ? '7' : '8'
  } else if (segment === '5') {
    // 左主幹部へは右冠動脈から(左冠動脈は全部が閉塞の先)
    donor = dominance === 'left' ? '3' : '4PD'
    recipient = '7'
  } else if (LEFT.has(segment)) {
    donor = dominance === 'right' ? '4AV' : '9'
    recipient = segment === '11' ? '13' : segment
  } else {
    donor = route === 'septal' ? '7' : '13'
    recipient = route === 'septal' && dominance !== 'left' ? '4PD' : '3'
    if (segment === '3' || segment === '4PD' || segment === '4AV') recipient = segment
  }
  return { kind: route, donor, recipient, werner_cc: werner, rentrop }
}
