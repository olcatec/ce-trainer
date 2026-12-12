/**
 * 症例の冠動脈の走行のパターン。同じ症例(同じ病変・答え)でも、始めるたびに冠動脈の走行と心臓の大きさ・傾きを変える
 * (2026-12-12 オーナー指示「各症例で冠動脈の走行を複数・ランダムに・10 パターンぐらい」「4PD・LAD の支配領域・太さ・蛇行・
 * LMT の長さ・起始部も人により違う。もっと変えて」)。
 * パターン k は、症例の種と k から決まる(同じ k なら毎回同じ形)。0 は症例に書いたままの形。
 * 優位の型と病変(区域・位置・狭窄度)は変えないので、答えと採点は変わらない
 */
import type { CathCaseDoc } from './caseDoc'

/** パターンの数(0 は症例のまま) */
export const VARIANT_COUNT = 12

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

/** 割合の表(合計 1)から 1 つ選び、その幅の中の値にする */
function _pick(table: readonly (readonly [number, number, number])[], next: () => number): number {
  let roll = next()
  for (const [share, low, high] of table) {
    if (roll < share) return low + (high - low) * next()
    roll -= share
  }
  const last = table[table.length - 1]!
  return last[1] + (last[2] - last[1]) * next()
}

/**
 * 後下行枝が後室間溝を下りる割合(%)の分布: 溝の 1/4 で 25 %・1/2 で 38 %・3/4 で 27 %・心尖まで 10 %
 * (Vimala 2026 の 23/40/30/7 % と、引用の Subramanian の 28.5/37.5/23.2/10.7 % の間)
 */
const PD_REACH: readonly (readonly [number, number, number])[] = [
  [0.25, 22, 32],
  [0.38, 45, 58],
  [0.27, 68, 82],
  [0.1, 92, 100]
]
/**
 * 前下行枝の終わり方(lad_reach_pct)の分布。心尖の手前で終わる A 型・心尖までの B 型・回り込む C 型
 * (Ilia 2001: 回り込みは右優位 47 %・左優位 87 %。心尖の手前で終わるのは 22〜27 %。Granata 2025 の総説)
 */
const LAD_REACH: Record<'right' | 'left', readonly (readonly [number, number, number])[]> = {
  right: [
    [0.25, 0, 39],
    [0.28, 40, 59],
    [0.47, 60, 100]
  ],
  left: [
    [0.05, 0, 39],
    [0.08, 40, 59],
    [0.87, 60, 100]
  ]
}

/**
 * パターン k の症例。変えるもの(症例の値からの幅):
 * - 種(蛇行の波・細い枝・人ごとのばらつきの向き・走行のゆらぎ)と、走行のゆらぎ 50〜100(最大 12 mm ほど)
 * - 人ごとのばらつき 20〜100・蛇行 ±40(0〜90)・細い枝の多さ 40〜100・血管ごとの太さ ±18 %
 * - 後下行枝の長さと前下行枝の終わり方(解剖の文献の割合で選ぶ)・左主幹部の長さ 45〜180 %
 * - 入口部: 弁輪からの高さ 左 14・右 17 mm ±5 mm・右の入口部の向き ±15°・左右の開き 123° ±15°
 * - 心臓の大きさ ±10 %・正面での傾き ±15°・体の軸のまわり ±12°・長軸のまわり ±10°
 */
export function caseVariant(doc: CathCaseDoc, k: number): CathCaseDoc {
  if (k <= 0) return doc
  const next = _random(doc.anatomy.seed * 7919 + k * 104729)
  const spread = (width: number) => (next() * 2 - 1) * width
  const anatomy = doc.anatomy
  const heart = anatomy.heart
  const size = (pct: number) => _clamp(pct * (1 + spread(0.18)), 60, 140)
  return {
    ...doc,
    anatomy: {
      ...anatomy,
      seed: anatomy.seed + k * 1009,
      variation_pct: _clamp(20 + 80 * next(), 20, 100),
      tortuosity_pct: _clamp(anatomy.tortuosity_pct + spread(40), 0, 90),
      twigs_pct: _clamp(40 + 60 * next(), 40, 100),
      course_pct: _clamp(50 + 50 * next(), 50, 100),
      size_pct: {
        lad: size(anatomy.size_pct.lad),
        lcx: size(anatomy.size_pct.lcx),
        rca: size(anatomy.size_pct.rca)
      },
      pd_reach_pct: Math.round(_pick(PD_REACH, next)),
      lad_reach_pct: Math.round(
        _pick(LAD_REACH[anatomy.dominance === 'left' ? 'left' : 'right'], next)
      ),
      lm_length_pct: _clamp(45 + 135 * next(), 45, 180),
      heart: {
        size_pct: _clamp(heart.size_pct + spread(10), 80, 130),
        frontal_ddeg: _clamp(heart.frontal_ddeg + spread(150), -200, 200),
        axial_ddeg: _clamp(heart.axial_ddeg + spread(120), -200, 200),
        roll_ddeg: _clamp(heart.roll_ddeg + spread(100), -200, 200)
      }
    },
    aorta: {
      left_ostium_height_mm: 14 + spread(5),
      right_ostium_height_mm: 17 + spread(5),
      right_ostium_angle_deg: -15 + spread(15),
      ostia_separation_deg: 123 + spread(15)
    }
  }
}

/** 始めるときのパターン(前回と同じものは避ける) */
export function pickVariant(previous: number | null, random: () => number = Math.random): number {
  const k = Math.floor(random() * VARIANT_COUNT)
  return k === previous ? (k + 1) % VARIANT_COUNT : k
}
