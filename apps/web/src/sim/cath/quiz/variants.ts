/**
 * 症例の冠動脈の走行のパターン。同じ症例(同じ病変・答え)でも、始めるたびに冠動脈の形と心臓の大きさ・傾きを変える
 * (2026-12-12 オーナー指示・計画 F。分布は実際の造影のデータと文献から。variantTables.ts)。
 * パターン k は、症例の種と k から決まる(同じ k なら毎回同じ形)。0 は症例に書いたままの形。
 * 5 つに 1 つ(6 パターン)は、やや極端な走行(強い蛇行・羊飼いの杖型・心臓の向き・左主幹部の長さ・高い入口部・太さ・支配領域の偏り)を 2 つ重ねる。
 * 病変(区域・位置・狭窄度)は変えないので、答えと採点は変わらない。優位の型は、症例に要る区域がどの型にもあるときだけ変える
 */
import type { Dominance } from '../coronaryCore'
import type { CathCaseDoc, OstiaSpec } from './caseDoc'
import { applyExtremes } from './variantExtremes'
import {
  DIAGONALS,
  DOMINANCE,
  FEMALE_SHARE,
  HEART,
  LAD_REACH,
  LM_LENGTH_MM,
  MARGINALS,
  normal,
  OSTIA,
  PD_REACH,
  pick,
  POSTEROLATERALS,
  RAMUS_SHARE,
  segmentDominances,
  SIZE,
  TORTUOUS_SHARE
} from './variantTables'

/** パターンの数(0 は症例のまま。オーナー決定: 症例ごとに固定の 30) */
export const VARIANT_COUNT = 30

/** 種と k から決まる 0〜1 の乱数の列(mulberry32) */
function _random(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const _clamp = (value: number, low: number, high: number) =>
  Math.round(Math.min(high, Math.max(low, value)))

/** 症例に要る区域(病変・側副血行路の両端・梗塞) */
function _requiredSegments(doc: CathCaseDoc): string[] {
  return [
    ...doc.lesions.flatMap(l => [
      l.segment,
      ...(l.cto?.collaterals ?? []).flatMap(c => [c.donor, c.recipient])
    ]),
    ...(doc.wall?.infarcts ?? []).map(i => i.segment)
  ]
}

/** このパターンで選べる優位の型(要る区域がすべてある型) */
export function allowedDominances(doc: CathCaseDoc): Dominance[] {
  const required = _requiredSegments(doc)
  return (['right', 'left', 'balanced'] as const).filter(d =>
    required.every(s => segmentDominances(s).includes(d))
  )
}

/** 出題する枝と、区域の境界に使う枝を残す。 */
function _atLeast(required: readonly string[], counts: Record<string, number>, n: number): number {
  return Math.max(n, ...required.map(s => counts[s] ?? 0))
}

/** パターン k の症例(分布と根拠は variantTables.ts) */
export function caseVariant(doc: CathCaseDoc, k: number): CathCaseDoc {
  if (k <= 0) return doc
  const { anatomy, aorta } = variantAnatomy(doc.anatomy, k, {
    required: _requiredSegments(doc),
    allowed: allowedDominances(doc)
  })
  // 左優位の #15 も後下行枝。病変の遠位に比較できる区間を残す。
  if (
    doc.lesions.some(l => l.segment === '4PD' || l.segment === '15') &&
    anatomy.pd_reach_pct !== undefined
  )
    anatomy.pd_reach_pct = Math.max(60, anatomy.pd_reach_pct)
  return { ...doc, anatomy, aorta }
}

/** 走行のパターンで変えた木の形と、入口部 */
export interface VariantAnatomy {
  anatomy: CathCaseDoc['anatomy']
  aorta: Required<OstiaSpec>
}

/**
 * 元の形 anatomy の、パターン k(1 以上)の走行(症例に依らない部分。「バーチャル冠動脈」も使う)。
 * required は残す区域(対角枝・鈍縁枝の数の下限に使う)、allowed は選べる優位の型
 * (引いた型が無ければ元の形の型)。同じ anatomy・k・指定なら毎回同じ形
 */
export function variantAnatomy(
  anatomy: CathCaseDoc['anatomy'],
  k: number,
  { required, allowed }: { required: readonly string[]; allowed: readonly Dominance[] }
): VariantAnatomy {
  const next = _random(anatomy.seed * 7919 + k * 104729)
  const heart = anatomy.heart
  const drawn = pick(DOMINANCE, next)
  const dominance = allowed.includes(drawn) ? drawn : anatomy.dominance
  // 症例は性別を持たない(背景は出さない)。パターンごとに中で決め、蛇行の割合と太さだけに使う(カテの患者は男性が多い)。
  // 別の乱数の列から引く(ほかの項目の引き方を変えず、12-12 に見たパターンの形を保つ)
  const female = _random(anatomy.seed * 6007 + k * 92821)() < FEMALE_SHARE
  const tortuous = next() < TORTUOUS_SHARE[female ? 'female' : 'male']
  const size = (pct: number) =>
    _clamp(pct * (female ? SIZE.female : 1) * normal(next, 1, SIZE.sd), 60, 140)
  const lmMm = Math.min(
    LM_LENGTH_MM.max,
    Math.max(LM_LENGTH_MM.min, normal(next, LM_LENGTH_MM.mean, LM_LENGTH_MM.sd))
  )
  // 下壁の分担。後下行枝と LAD の発達を逆順の四分位から取り、四分位内には幅を持たせる。
  const territory = next()
  const [pdLow, pdHigh] = pick(PD_REACH, () => territory)
  const [ladLow, ladHigh] = pick(
    LAD_REACH[dominance === 'left' ? 'left' : 'right'],
    () => (3 - Math.floor(territory * 4) + next()) / 4
  )
  const ladMin = pdHigh <= 32 ? Math.max(84, ladLow) : ladLow
  const variant: VariantAnatomy = {
    anatomy: {
      ...anatomy,
      dominance,
      seed: anatomy.seed + k * 1009,
      variation_pct: _clamp(20 + 80 * next(), 20, 100),
      tortuosity_pct: tortuous
        ? _clamp(55 + 40 * next(), 0, 100)
        : _clamp(10 + 35 * next(), 0, 100),
      branch_tortuosity_pct: tortuous
        ? _clamp(75 + 25 * next(), 0, 100)
        : _clamp(35 + 35 * next(), 0, 100),
      twigs_pct: _clamp(40 + 60 * next(), 40, 100),
      course_pct: _clamp(50 + 50 * next(), 50, 100),
      size_pct: {
        lad: size(anatomy.size_pct.lad),
        lcx: size(anatomy.size_pct.lcx),
        rca: size(anatomy.size_pct.rca)
      },
      // 基準走行で明示された分岐を残す。指定がない症例では従来の分布を保つ。
      diagonals: _atLeast(
        required,
        { '9': 1, '10': 2 },
        Math.max(anatomy.diagonals ?? 0, pick(DIAGONALS, next))
      ),
      marginals: _atLeast(required, { '12': 1 }, pick(MARGINALS, next)),
      posterolaterals: pick(POSTEROLATERALS, next),
      ramus: next() < RAMUS_SHARE ? 1 : 0,
      pd_reach_pct: Math.round(pdLow + (pdHigh - pdLow) * next()),
      lad_reach_pct: Math.round(ladMin + (ladHigh - ladMin) * next()),
      lm_length_pct: _clamp((lmMm / LM_LENGTH_MM.model) * 100, 40, 200),
      heart: {
        size_pct: _clamp(heart.size_pct * normal(next, 1, HEART.sizeSdPct / 100), 80, 130),
        frontal_ddeg: _clamp(
          heart.frontal_ddeg + normal(next, 0, HEART.frontalSdDeg * 10),
          -200,
          200
        ),
        axial_ddeg: _clamp(heart.axial_ddeg + normal(next, 0, HEART.axialSdDeg * 10), -200, 200),
        roll_ddeg: _clamp(heart.roll_ddeg + normal(next, 0, HEART.rollSdDeg * 10), -200, 200)
      }
    },
    aorta: {
      left_ostium_height_mm: Math.min(22, Math.max(8, normal(next, ...OSTIA.left))),
      right_ostium_height_mm: Math.min(25, Math.max(10, normal(next, ...OSTIA.right))),
      right_ostium_angle_deg: Math.min(5, Math.max(-35, normal(next, ...OSTIA.rightAngle))),
      ostia_separation_deg: Math.min(145, Math.max(100, normal(next, ...OSTIA.separation)))
    }
  }
  // 5 つに 1 つは、やや極端な走行にする(variantExtremes.ts)
  applyExtremes(k, variant.anatomy, variant.aorta, next)
  return variant
}

/** 始めるときのパターン(前回と同じものは避ける) */
export function pickVariant(previous: number | null, random: () => number = Math.random): number {
  const k = Math.floor(random() * VARIANT_COUNT)
  return k === previous ? (k + 1) % VARIANT_COUNT : k
}
