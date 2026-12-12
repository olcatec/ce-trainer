// 実際の造影(real.mjs)と自前(synthetic.mts)の数値を並べる。
//   node tools/cath-anatomy-stats/compare.mjs <reference.json> <synthetic.json>
import { readFileSync } from 'node:fs'

const [refPath, synPath] = process.argv.slice(2)
const ref = JSON.parse(readFileSync(refPath, 'utf8'))
const syn = JSON.parse(readFileSync(synPath, 'utf8'))

const range = v => (v ? `${v.p50}(${v.p25}〜${v.p75})` : '—')
const lines = ['| 区域 | 値 | 実際 | 自前 | 判定 |', '|---|---|---|---|---|']
for (const name of Object.keys(ref.segments)) {
  const r = ref.segments[name]
  const s = syn.segments[name]
  for (const key of ['lengthWidths', 'tortuosity', 'bends', 'widthMm', 'lengthMm'].filter(
    k => r[k]
  )) {
    // 自前の中央値が、実際の 25〜75 % の範囲に入るか
    const inside = s && s[key].p50 >= r[key].p25 && s[key].p50 <= r[key].p75
    lines.push(
      `| ${name} | ${key} | ${range(r[key])} | ${range(s?.[key])} | ${s ? (inside ? '○' : '×') : '—'} |`
    )
  }
  lines.push(`| ${name} | 蛇行ありの割合 | ${r.tortuousShare} | ${s?.tortuousShare ?? '—'} | |`)
}
lines.push('', '| 枝の組 | 実際(本数: 割合) | 自前 |', '|---|---|---|')
for (const group of Object.keys(ref.branches)) {
  const show = b =>
    Object.entries(b?.share ?? {})
      .map(([k, v]) => `${k}: ${v}`)
      .join('・')
  lines.push(`| ${group} | ${show(ref.branches[group])} | ${show(syn.branches[group])} |`)
}
console.log(lines.join('\n'))
