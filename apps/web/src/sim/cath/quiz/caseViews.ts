/**
 * 症例(遊んだパターン)の木から、病変がよく見える角度を出す(結果の画面と心カテクイック判定で使う)。
 * 心カテクイック判定は、出題したらすぐ、この上位 2 方向を並べて見せる(2026-12-17 オーナー決定)
 */
import { AortaModel, type VesselName } from '../aortaCore'
import { loadCathCore } from '../core'
import { posedAorta } from '../heartPose'
import type { CarmAngles } from '@/sim/shared/xray/carmCamera'
import { bestViews, rankViews, type RankedView } from './bestViews'
import {
  caseAorta,
  caseRhythm,
  caseTree,
  responsibleLesion,
  type CathCaseDoc,
  type CathView
} from './caseDoc'
import { STANDARD_VIEWS } from './angleControl'
import { injectedSide } from './findings'

/** 2 方向は、どちらかの軸でこれだけ離す(bestViews の 2 つ目と同じ) */
export const QUICK_APART_DEG = 30

/** 遊んだパターンの木で、責任病変がよく見える角度(上位 2 つまで。コアを読み込んでから呼ぶ) */
export function caseBestViewsSync(doc: CathCaseDoc, index = 0): RankedView[] {
  const lesion = doc.lesions[index]
  if (!lesion) return []
  const model = new AortaModel(posedAorta(caseAorta(doc), doc.anatomy.heart))
  try {
    return bestViews(model.coronaryTree(caseTree(doc)), lesion, caseRhythm(doc))
  } finally {
    model.dispose()
  }
}

/** コアを読み込んで caseBestViewsSync */
export async function caseBestViews(doc: CathCaseDoc, index = 0): Promise<RankedView[]> {
  await loadCathCore()
  return caseBestViewsSync(doc, index)
}

const _apart = (a: CarmAngles, b: CarmAngles) =>
  Math.abs(a.lao - b.lao) >= QUICK_APART_DEG || Math.abs(a.cranial - b.cranial) >= QUICK_APART_DEG

/**
 * 心カテクイック判定の始めの 2 方向。よく見える角度の上位 2 つ。
 * 1 つしかなければ、その冠動脈のよく使う角度(撮影の順)から、1 つ目と QUICK_APART_DEG 以上離れたものを足す
 */
export function quickViews(
  doc: CathCaseDoc,
  best: readonly RankedView[],
  side = quickSide(doc)
): [CathView, CathView] {
  const vessel: VesselName = best[0]?.vessel ?? side
  const pick = (view: CarmAngles): CathView => ({ vessel, lao: view.lao, cranial: view.cranial })
  const pair = VESSEL_PAIRS[vessel]
  const first = best[0] ? pick(best[0]) : pick(pair[0])
  const second =
    best[1] && _apart(best[0]!, best[1])
      ? pick(best[1])
      : pick(
          STANDARD_VIEWS[vessel].map(view => view.angles).find(view => _apart(first, view)) ??
            pair[1]
        )
  return [first, second]
}

/** 左右を切り替えたときの 2 方向(その冠動脈の定番。2026-12-17 プランで承認) */
export const VESSEL_PAIRS: Record<VesselName, [CarmAngles, CarmAngles]> = {
  lca: [
    { lao: -30, cranial: -25 },
    { lao: 50, cranial: 30 }
  ],
  rca: [
    { lao: 45, cranial: 0 },
    { lao: -30, cranial: 0 }
  ]
}

/** 対象病変がないときも左右のどちらからでも始める。 */
export function quickSide(doc: CathCaseDoc): VesselName {
  const first = responsibleLesion(doc)
  return first ? injectedSide(first.segment) : doc.anatomy.seed % 2 ? 'lca' : 'rca'
}

/** 両側とも同じ手順で 2 方向を選び、病変なしのときも開始角度を固定しない。 */
export async function quickPairs(doc: CathCaseDoc) {
  await loadCathCore()
  const model = new AortaModel(posedAorta(caseAorta(doc), doc.anatomy.heart))
  try {
    const tree = model.coronaryTree(caseTree(doc))
    const pair = (side: VesselName) => {
      const targets = doc.lesions.filter(l => injectedSide(l.segment) === side)
      const regions = side === 'rca' ? ['1', '2', '3'] : ['6', '7', '11', '13']
      const seed = doc.anatomy.seed
      // CTO の反対側は、側副血行路が出る区域を含める。
      const donor = doc.lesions
        .flatMap(l => l.cto?.collaterals ?? [])
        .find(c => c.rentrop > 0 && injectedSide(c.donor) === side)
      const target =
        targets[0] ??
        (donor
          ? { segment: donor.donor, position_pct: 50 }
          : {
              segment: regions[seed % regions.length]!,
              position_pct: 35 + (seed % 30)
            })
      const best = bestViews(tree, target, caseRhythm(doc))
      const first = best[0]
      // 同じ側に病変が 2 つあれば、もう一方がよく見える角度を 2 枚目にする。
      if (first && targets[1]) {
        const second = rankViews(tree, targets[1], caseRhythm(doc)).find(view =>
          _apart(first, view)
        )
        if (second) best[1] = second
      }
      return quickViews(doc, best, side)
    }
    return { lca: pair('lca'), rca: pair('rca') }
  } finally {
    model.dispose()
  }
}
