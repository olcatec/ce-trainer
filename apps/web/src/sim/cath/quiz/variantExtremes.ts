/**
 * やや極端な冠動脈の走行(2026-12-12 オーナー「やや極端な走行の症例も例に入れてもよい」)。
 * 30 パターンのうち 5 つに 1 つ(k を 5 で割って 4 余るもの・6 つ)で、下の中から 2 つを重ねる。
 * まれな起始の異常(反対の洞から出る など)は入れない(オーナー決定)。値の幅は分布の端(SD の 2 倍ほど)か、まれな型
 */
import type { CathCaseDoc } from './caseDoc'

/** 極端にするパターン(k % EXTREME_EVERY === EXTREME_EVERY - 1) */
export const EXTREME_EVERY = 5

type Anatomy = CathCaseDoc['anatomy']
type Aorta = NonNullable<CathCaseDoc['aorta']>
interface Extreme {
  id: string
  apply(anatomy: Anatomy, aorta: Aorta, next: () => number): void
}

const _between = (next: () => number, low: number, high: number) =>
  Math.round(low + (high - low) * next())

export const EXTREMES: readonly Extreme[] = [
  {
    // 強い蛇行(コルクスクリュー)。蛇行ありの人の中でも強い方
    id: 'corkscrew',
    apply(anatomy, _aorta, next) {
      anatomy.tortuosity_pct = _between(next, 95, 100)
      anatomy.branch_tortuosity_pct = 100
      anatomy.course_pct = 100
    }
  },
  {
    // 羊飼いの杖型の右冠動脈(全体の約 4 %。Saglam 2015)
    id: 'shepherds-crook',
    apply(anatomy, _aorta, next) {
      anatomy.rca_crook_mm = _between(next, 10, 14)
    }
  },
  {
    // 心臓が寝ている・立っている(長軸の正面の角度が平均から ±2 SD = ±18〜20°。Kayyali 2025)
    id: 'heart-axis',
    apply(anatomy, _aorta, next) {
      const sign = next() < 0.5 ? -1 : 1
      anatomy.heart = {
        ...anatomy.heart,
        frontal_ddeg: Math.max(-200, Math.min(200, sign * _between(next, 180, 200)))
      }
    }
  },
  {
    // 左主幹部がとても短い(2〜3 mm)か長い(18〜20 mm)。論文の木は約 13 mm
    id: 'left-main',
    apply(anatomy, _aorta, next) {
      anatomy.lm_length_pct = next() < 0.5 ? 40 : _between(next, 140, 155)
    }
  },
  {
    // 入口部が高い(弁輪から +2 SD。左 20・右 24 mm ほど。Tops 2008)
    id: 'high-ostia',
    apply(_anatomy, aorta, next) {
      aorta.left_ostium_height_mm = 19 + 2 * next()
      aorta.right_ostium_height_mm = 22 + 2 * next()
    }
  },
  {
    // 太い・細い冠動脈(±22 %)
    id: 'caliber',
    apply(anatomy, _aorta, next) {
      const k = next() < 0.5 ? 0.78 : 1.22
      const size = (pct: number) => Math.round(Math.max(60, Math.min(140, pct * k)))
      anatomy.size_pct = {
        lad: size(anatomy.size_pct.lad),
        lcx: size(anatomy.size_pct.lcx),
        rca: size(anatomy.size_pct.rca)
      }
    }
  },
  {
    // 支配領域の偏り: 前下行枝が心尖の手前で終わり後下行枝が心尖まで、またはその逆
    id: 'territory',
    apply(anatomy, _aorta, next) {
      const pdLong = next() < 0.5
      anatomy.pd_reach_pct = pdLong ? _between(next, 95, 100) : _between(next, 20, 25)
      anatomy.lad_reach_pct = pdLong ? _between(next, 5, 30) : _between(next, 95, 100)
    }
  }
]

/** パターン k が極端なら、2 つの特徴を重ねる(症例のパターンの値を書き換える)。重ねた特徴の id を返す */
export function applyExtremes(
  k: number,
  anatomy: Anatomy,
  aorta: Aorta,
  next: () => number
): string[] {
  if (k % EXTREME_EVERY !== EXTREME_EVERY - 1) return []
  const first = Math.floor(next() * EXTREMES.length)
  const second = (first + 1 + Math.floor(next() * (EXTREMES.length - 1))) % EXTREMES.length
  const chosen = [EXTREMES[first]!, EXTREMES[second]!]
  for (const extreme of chosen) extreme.apply(anatomy, aorta, next)
  return chosen.map(e => e.id)
}
