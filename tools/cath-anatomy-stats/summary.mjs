// 実際の造影と自前の投影で共通の、まとめ方(中央値と 25〜75 %・枝の数の分布)。区域の名前は SYNTAX の番号にそろえる

/** 枝の数を数える組: コマに「親の区域」が写っているときだけ、その組の区域がいくつ写っているか */
export const BRANCH_GROUPS = {
  diagonals: { parent: '7', members: ['9', '9a', '10', '10a'] },
  marginals: { parent: '11', members: ['12', '12a', '12b'] },
  posterolaterals: { parent: '3', members: ['16', '16a', '16b', '16c'] }
}

const _quantile = (sorted, q) => {
  if (!sorted.length) return null
  const at = (sorted.length - 1) * q
  const lo = Math.floor(at)
  const hi = Math.ceil(at)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (at - lo)
}

const _round = v => (v === null ? null : Math.round(v * 1000) / 1000)

/** 区域の形の数値の並び → 値ごとの中央値と 25・75 % */
export function summarize(list) {
  const out = { n: list.length }
  for (const key of ['lengthWidths', 'tortuosity', 'bends', 'widthMm', 'lengthMm']) {
    const values = list
      .map(m => m[key])
      .filter(v => Number.isFinite(v))
      .sort((a, b) => a - b)
    if (!values.length) continue
    out[key] = {
      p25: _round(_quantile(values, 0.25)),
      p50: _round(_quantile(values, 0.5)),
      p75: _round(_quantile(values, 0.75))
    }
  }
  // 蛇行あり(45° を超える曲がりが 3 つ以上)の割合
  out.tortuousShare = _round(list.filter(m => m.bends >= 3).length / Math.max(1, list.length))
  return out
}

/** コアの区域の名前(AHA)→ SYNTAX の名前 */
export function syntaxName(aha) {
  return { '4PD': '4', '4AV': '16' }[aha] ?? aha
}

/** コマごとの区域の名前の集まり → その組の枝の数の分布(割合) */
export function countBranches(images, group) {
  const { parent, members } = BRANCH_GROUPS[group]
  const counts = {}
  let n = 0
  for (const present of images) {
    if (!present.has(parent)) continue
    n++
    const k = members.filter(m => present.has(m)).length
    counts[k] = (counts[k] ?? 0) + 1
  }
  return {
    n,
    share: Object.fromEntries(
      Object.entries(counts).map(([k, v]) => [k, _round(v / Math.max(1, n))])
    )
  }
}
