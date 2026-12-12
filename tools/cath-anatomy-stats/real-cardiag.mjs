// 実際の造影の区域の形を、CARDIAG(arXiv 2607.22139。Zenodo 19958730。CC BY 4.0)の区域のマスクで測る。
// 角度・SID・SOD・画素の大きさがあるので、太さと長さを mm(アイソセンターの大きさ)でも出す。画像は使わず、マスクだけを読む。
//   node tools/cath-anatomy-stats/real-cardiag.mjs <cardiag のフォルダ> > tools/cath-anatomy-stats/reference-cardiag-anatomy.json
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readPng } from './png.mjs'
import { maskCenterline, measure, pathLength } from './shape.mjs'
import { BRANCH_GROUPS, countBranches, summarize } from './summary.mjs'

const root = process.argv[2]
if (!root) {
  console.error('使い方: node real-cardiag.mjs <cardiag のフォルダ>')
  process.exit(1)
}
/** CARDIAG のマスクの名前(01・09a …)→ SYNTAX の名前(1・9a …) */
const syntax = name => name.replace(/^0/, '')
const NOT_SEGMENTS = new Set([
  'img',
  'background',
  'binary',
  'catheter',
  'narrowings',
  'uncertainty'
])

const perSegment = {}
const images = []
let samples = 0
for (const dir of readdirSync(root).filter(d => /^\d{3}$/.test(d))) {
  const metaPath = join(root, dir, 'metadata.json')
  if (!existsSync(metaPath)) continue
  const meta = JSON.parse(readFileSync(metaPath, 'utf8'))
  const spacing = Number(String(meta.spacing).match(/[\d.]+/)?.[0])
  // 検出器の画素の大きさを、アイソセンターの大きさに直す
  const mmPerPixel = (spacing * Number(meta.sod)) / Number(meta.sid)
  if (!(mmPerPixel > 0)) continue
  samples++
  const present = new Set()
  for (const file of readdirSync(join(root, dir)).filter(f => f.endsWith('.png'))) {
    const name = file.slice(0, -4)
    if (NOT_SEGMENTS.has(name)) continue
    const png = readPng(join(root, dir, file))
    const mask = new Uint8Array(png.width * png.height)
    let any = false
    for (let i = 0; i < mask.length; i++) {
      if (png.data[i * png.channels] > 127) {
        mask[i] = 1
        any = true
      }
    }
    if (!any) continue
    const { path, width } = maskCenterline({ x0: 0, y0: 0, w: png.width, h: png.height, mask })
    const m = measure(path, width)
    if (!m) continue
    const segment = syntax(name)
    present.add(segment)
    ;(perSegment[segment] ??= []).push({
      ...m,
      widthMm: width * mmPerPixel,
      lengthMm: pathLength(path) * mmPerPixel
    })
  }
  images.push(present)
}

console.log(
  JSON.stringify(
    {
      source: 'CARDIAG (arXiv 2607.22139; Zenodo 19958730; CC BY 4.0)',
      images: samples,
      segments: Object.fromEntries(
        Object.entries(perSegment)
          .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))
          .map(([name, list]) => [name, summarize(list)])
      ),
      branches: Object.fromEntries(
        Object.keys(BRANCH_GROUPS).map(group => [group, countBranches(images, group)])
      )
    },
    null,
    2
  )
)
