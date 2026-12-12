// 実際の造影の区域の形と枝の数を測る(ARCADE の SYNTAX の区域の多角形。CC0。画像は使わず、注釈だけを読む)。
//   node tools/cath-anatomy-stats/real.mjs <annotations.json> [<annotations.json> …] > reference-anatomy.json
// 出すのは数値だけ(区域ごとの 長さ ÷ 太さ・蛇行の指標・曲がりの数 の中央値と 25〜75 %、コマごとの枝の数の分布)。
import { readFileSync } from 'node:fs'
import { measure, polygonCenterline } from './shape.mjs'
import { BRANCH_GROUPS, countBranches, summarize } from './summary.mjs'

const files = process.argv.slice(2)
if (!files.length) {
  console.error('使い方: node real.mjs <annotations.json> …')
  process.exit(1)
}

const perSegment = {}
const perImage = []
for (const file of files) {
  const data = JSON.parse(readFileSync(file, 'utf8'))
  const names = Object.fromEntries(data.categories.map(c => [c.id, c.name]))
  const byImage = new Map()
  for (const a of data.annotations) {
    const name = names[a.category_id]
    if (name === 'stenosis') continue
    if (!byImage.has(a.image_id)) byImage.set(a.image_id, [])
    byImage.get(a.image_id).push({ name, polygons: a.segmentation })
  }
  for (const segments of byImage.values()) {
    const present = new Set(segments.map(s => s.name))
    perImage.push(present)
    for (const { name, polygons } of segments) {
      const { path, width } = polygonCenterline(polygons)
      const m = measure(path, width)
      if (!m) continue
      ;(perSegment[name] ??= []).push(m)
    }
  }
}

const result = {
  source: 'ARCADE (Popov et al., Sci Data 2024; Zenodo 10.5281/zenodo.10390295; CC0)',
  images: perImage.length,
  segments: Object.fromEntries(
    Object.entries(perSegment)
      .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))
      .map(([name, list]) => [name, summarize(list)])
  ),
  branches: Object.fromEntries(
    Object.keys(BRANCH_GROUPS).map(group => [group, countBranches(perImage, group)])
  )
}
console.log(JSON.stringify(result, null, 2))
