// 自前の冠動脈の木を、実際によく撮る角度(CardioSYNTAX の 14,219 動画の上位)で写し、real.mjs と同じ式で測る。
//   JITI_ALIAS='{"@/":"<repo>/apps/web/src/"}' npx jiti tools/cath-anatomy-stats/synthetic.mts [パターンの数] > out/anatomy-synthetic.json
// 症例 × パターン × 角度ごとに 1 枚の「コマ」として数える。細い枝(番号なし)は実際の注釈にも無いので数えない。
import { readdirSync, readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { loadCathCoreSync } from '@/sim/cath/core'
import { AortaModel } from '@/sim/cath/aortaCore'
import { SEGMENT_LABELS } from '@/sim/cath/coronaryCore'
import { posedAorta } from '@/sim/cath/heartPose'
import { caseAorta, caseTree, parseCathCase } from '@/sim/cath/quiz/caseDoc'
import { caseVariant, VARIANT_COUNT } from '@/sim/cath/quiz/variants'
import { measure, pathLength } from './shape.mjs'
import { BRANCH_GROUPS, countBranches, summarize, syntaxName } from './summary.mjs'

/** よく撮る角度(LAO が正・頭側が正)。CardioSYNTAX の上位(LCA 10・RCA 6) */
const VIEWS = {
  lca: [
    [-15, -15],
    [0, 0],
    [30, -30],
    [-30, 30],
    [15, 15],
    [0, 30],
    [-30, 15],
    [15, -30],
    [15, 30],
    [-15, 15]
  ],
  rca: [
    [30, 0],
    [15, 15],
    [15, 0],
    [30, 15],
    [0, 30],
    [15, 30]
  ]
}
/** 側枝の名前 → SYNTAX の名前(枝の数を数える組に入るように) */
const SIDE_NAMES: Record<string, string> = {
  D1: '9',
  D2: '10',
  D3: '10a',
  M1: '12a',
  M2: '12b',
  M3: '14a',
  RD: '4',
  RM: '12',
  RI: '16a',
  RP: '16b',
  RPL3: '16c',
  CP: '14',
  CI: '14b',
  CD: '15'
}
const SOURCE_TO_ISO = 780

type Vec = [number, number, number]
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
]
const unit = (a: Vec): Vec => {
  const l = Math.hypot(...a) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}

/** 線源から見た透視の投影(検出器の面の mm)。拡大率も返す */
function projector(lao: number, cranial: number, center: Vec) {
  const a = (lao * Math.PI) / 180
  const b = (cranial * Math.PI) / 180
  const beam: Vec = [Math.sin(a) * Math.cos(b), -Math.cos(a) * Math.cos(b), Math.sin(b)]
  const source: Vec = [0, 1, 2].map(i => center[i]! - beam[i]! * SOURCE_TO_ISO) as Vec
  const u = unit(cross(beam, [0, 0, 1]))
  const v = cross(u, beam)
  return (p: Vec) => {
    const rel: Vec = [p[0] - source[0], p[1] - source[1], p[2] - source[2]]
    // アイソセンターの大きさ(mm)に写す(実際の CARDIAG の mm と同じ尺度)
    const k = SOURCE_TO_ISO / dot(rel, beam)
    return { xy: [dot(rel, u) * k, dot(rel, v) * k] as [number, number], scale: k }
  }
}

const root = process.cwd()
const wasm = readFileSync(`${root}/apps/web/src/wasm/sim-cath/sim_cath_bg.wasm`)
loadCathCoreSync(wasm)
const dir = `${root}/scenarios/cath/`
const docs = readdirSync(dir)
  .filter(f => f.endsWith('.yaml'))
  .map(f => parseCathCase(JSON.stringify(parse(readFileSync(dir + f, 'utf8')))))
const count = Math.min(Number(process.argv[2] ?? VARIANT_COUNT), VARIANT_COUNT)

const perSegment: Record<string, ReturnType<typeof measure>[]> = {}
const images: Set<string>[] = []
for (const base of docs) {
  for (let k = 0; k < count; k++) {
    const doc = caseVariant(base, k)
    const model = new AortaModel(posedAorta(caseAorta(doc), doc.anatomy.heart))
    const tree = model.coronaryTree(caseTree(doc))
    model.dispose()
    // 枝ごとに、区域のひと続きの点の並び(左右・名前つき)
    const runs: { side: number; name: string; points: number[] }[] = []
    tree.branches.forEach((branch, b) => {
      const branchName = tree.names[b]!
      if (branchName.startsWith('twig') || branchName.startsWith('septal')) return
      for (let i = branch.first; i < branch.first + branch.count; i++) {
        const label = SEGMENT_LABELS[tree.segments[i]!] || (branchName === 'RM' ? '12' : '')
        if (!label) continue
        const name = SIDE_NAMES[branchName] ?? syntaxName(label)
        const last = runs.at(-1)
        if (last && last.name === name && last.points.at(-1) === i - 1) last.points.push(i)
        else runs.push({ side: tree.side[i]!, name, points: [i] })
      }
    })
    for (const [vessel, side] of [
      ['lca', 0],
      ['rca', 1]
    ] as const) {
      const mine = runs.filter(r => r.side === side)
      const all = mine.flatMap(r => r.points)
      const center = [0, 1, 2].map(
        c => all.reduce((s, i) => s + tree.points[i * 5 + c]!, 0) / all.length
      ) as Vec
      for (const [lao, cranial] of VIEWS[vessel]) {
        const project = projector(lao, cranial, center)
        const present = new Set<string>()
        for (const run of mine) {
          const projected = run.points.map(i =>
            project([0, 1, 2].map(c => tree.points[i * 5 + c]!) as Vec)
          )
          const width =
            projected.reduce(
              (s, p, j) => s + 2 * tree.points[run.points[j]! * 5 + 3]! * p.scale,
              0
            ) / projected.length
          const path = projected.map(p => p.xy)
          const shape = measure(path, width)
          if (!shape) continue
          const m = { ...shape, widthMm: width, lengthMm: pathLength(path) }
          present.add(run.name)
          ;(perSegment[run.name] ??= []).push(m)
        }
        images.push(present)
      }
    }
  }
}

console.log(
  JSON.stringify(
    {
      source: `自前の木(症例 ${docs.length} × パターン ${count} × よく撮る角度)`,
      images: images.length,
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
