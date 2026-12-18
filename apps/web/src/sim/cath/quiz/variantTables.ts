/**
 * 冠動脈の走行のパターンの分布(実際の造影のデータと文献から。docs/research/cath-anatomy-variation.md)。
 * 値は「人の中の割合」。コマに写る数(ARCADE)は見え方を含むので、文献の値を使い、測った数で確かめる
 */
import type { Dominance } from '../coronaryCore'

/** 割合の表 [割合, 値](合計 1) */
export type Table<T> = readonly (readonly [number, T])[]

/** 優位の型: 右 85・左 9・バランス 6 %(Aricatt 2023。CardioSYNTAX のラベルは右 87.5・左 12.5 %) */
export const DOMINANCE: Table<Dominance> = [
  [0.85, 'right'],
  [0.09, 'left'],
  [0.06, 'balanced']
]
/** 対角枝の数(0 は 3 % だが、論文の木の対角枝の区域は #9・#10 なので 1 から): 1/2/3 本 = 36/47/17 %(CTA 87 例) */
export const DIAGONALS: Table<number> = [
  [0.36, 1],
  [0.47, 2],
  [0.17, 3]
]
/**
 * 鈍縁枝の数: 1/2/3 本 = 55/35/10 %(数の分布の文献は無い。CARDIAG の角度つきのコマで写る数が 0/1/2 = 14/67/19 % なのに合わせた)
 */
export const MARGINALS: Table<number> = [
  [0.55, 1],
  [0.35, 2],
  [0.1, 3]
]
/** 右冠動脈の後側壁枝の数(右優位): 0/1/2 本 = 25/45/30 %(ARCADE のコマの 0/1/2 本以上 = 30/43/27 %) */
export const POSTEROLATERALS: Table<number> = [
  [0.25, 0],
  [0.45, 1],
  [0.3, 2]
]
/** 中間枝: 30 %(2 本の 4 % は 1 本にまとめる。Rosani 2025) */
export const RAMUS_SHARE = 0.34
/** 後下行枝が溝を下りる割合(%): 1/4・1/2・3/4・心尖 = 25/38/27/10 %(Vimala 2026・Subramanian) */
export const PD_REACH: Table<readonly [number, number]> = [
  [0.25, [22, 32]],
  [0.38, [45, 58]],
  [0.27, [68, 82]],
  [0.1, [92, 100]]
]
/** 前下行枝の終わり方(lad_reach_pct): 心尖の手前 A・心尖まで B・回り込む C(Ilia 2001・Granata 2025) */
export const LAD_REACH: Record<'right' | 'left', Table<readonly [number, number]>> = {
  right: [
    [0.25, [0, 39]],
    [0.28, [40, 59]],
    [0.47, [60, 100]]
  ],
  left: [
    [0.05, [0, 39]],
    [0.08, [40, 59]],
    [0.87, [60, 100]]
  ]
}
/** パターンの中で使う性別の割合(症例は性別を持たない。冠動脈造影を受ける人の約 3 割が女性とした目安) */
export const FEMALE_SHARE = 0.3
/** 蛇行あり(45° を超える曲がりが 3 つ以上)の人の割合: 男 20・女 45 %(Chiha 2016・Li 2011) */
export const TORTUOUS_SHARE = { male: 0.2, female: 0.45 } as const
/** 左主幹部の長さ(mm): 9 ± 4(2〜20)(Siriwiwattana 2022)。論文の木の左主幹部は約 13 mm */
export const LM_LENGTH_MM = { mean: 9, sd: 4, min: 2, max: 20, model: 13 } as const
/** 入口部の高さ(弁輪から mm): 左 14.4 ± 2.9・右 17.2 ± 3.3(Tops 2008)。向きと開きの幅は仮定 */
export const OSTIA = {
  left: [14.4, 2.9],
  right: [17.2, 3.3],
  rightAngle: [-15, 8],
  separation: [123, 10]
} as const
/** 心臓の長軸の向きのばらつき: 正面と横断面で SD 9°(Kayyali 2025・UK Biobank)。長軸のまわりは仮定。大きさ SD 8 % */
export const HEART = { frontalSdDeg: 9, axialSdDeg: 9, rollSdDeg: 6, sizeSdPct: 8 } as const
/** 女性の冠動脈は 9 % 細い(Dodge 1992)。血管ごとの太さのばらつき SD 10 %(仮定) */
export const SIZE = { female: 0.91, sd: 0.1 } as const

/** 出題に使う区域と枝が揃う優位の型。 */
export function segmentDominances(segment: string): Dominance[] {
  if (segment === '4AV') return ['right']
  if (segment === '4PD') return ['right', 'balanced']
  // #14 の出題は回旋枝から後側壁枝 CP が出る型に限る。
  if (segment === '14') return ['left', 'balanced']
  if (segment === '15') return ['left']
  return ['right', 'left', 'balanced']
}

/** 乱数の列(0〜1)から表の値を選ぶ */
export function pick<T>(table: Table<T>, next: () => number): T {
  let roll = next()
  for (const [share, value] of table) {
    if (roll < share) return value
    roll -= share
  }
  return table[table.length - 1]![1]
}

/** 正規分布(Box–Muller) */
export function normal(next: () => number, mean: number, sd: number): number {
  const u = Math.max(1e-9, next())
  return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * next())
}
