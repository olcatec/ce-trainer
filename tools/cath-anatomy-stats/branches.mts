// バーチャル冠動脈の病変なしの木を 1 本ずつ測る。投影方向の数で重みが変わらないようにする。
import { readFileSync } from 'node:fs'
import { Vector3 } from 'three'
import { loadCathCoreSync } from '@/sim/cath/core'
import { AortaModel } from '@/sim/cath/aortaCore'
import type { CoronaryTree } from '@/sim/cath/coronaryCore'
import { exploreAnatomy, SEED_MAX } from '@/sim/cath/explore/state'
import { posedAorta } from '@/sim/cath/heartPose'
import { TEST_AORTA } from '@/sim/cath/spike/testAorta'

function _measure(tree: CoronaryTree) {
  const { names, branches, branchOrigins, points } = tree
  const point = (i: number) => new Vector3().fromArray(points, 5 * i)
  const origin = (name: string) => branchOrigins[names.indexOf(name)]!
  const end = (name: string) => {
    const b = branches[names.indexOf(name)]!
    return b.first + b.count - 1
  }
  const arc = (from: number, to: number) => {
    let sum = 0
    for (let i = from; i < to; i++) sum += point(i).distanceTo(point(i + 1))
    return sum
  }
  // 分岐点から中心線に沿って 10 mm 先までの方向。起始が親の壁内にある分も含める。
  const ray = (start: number, first: number, last: number) => {
    const p = point(start)
    let q = p.clone()
    let left = 10
    for (let i = first; i <= last; i++) {
      const r = point(i)
      const length = q.distanceTo(r)
      if (length >= left) return q.lerp(r, left / length).sub(p)
      q = r
      left -= length
    }
    return null
  }
  const metrics: Record<string, number> = {}
  const fork = origin('LCx')
  const lm = names.includes('RM') ? 'LM3' : 'LM2'
  for (const [parent, child, key] of [
    ['LAD', 'LCx', lm],
    ['LAD', 'D1', 'D1'],
    ['LCx', 'M1', 'M1'],
    ['RCA', 'RD', 'crux']
  ] as const) {
    const b = branches[names.indexOf(child)]
    if (!b) continue
    const o = origin(child)
    const a = ray(o, o + 1, end(parent))
    const d = ray(o, b.first, end(child))
    if (a && d) metrics[key + 'Deg'] = (a.angleTo(d) * 180) / Math.PI
  }
  for (const name of ['D1', 'D2', 'D3', 'S1', 'M1', 'M2', 'M3', 'RM', 'CP', 'RD']) {
    const branch = branches[names.indexOf(name)]
    if (!branch) continue
    const o = origin(name)
    const first = name.startsWith('M') ? branches[1]!.first : fork
    if (/^[DMS]/.test(name)) metrics[name + 'OriginMm'] = arc(first, o)
    metrics[name + 'LengthMm'] = arc(branch.first, end(name))
  }
  for (const pair of ['D', 'M']) {
    if (names.includes(pair + '2'))
      metrics[pair + 'GapMm'] = metrics[pair + '2OriginMm']! - metrics[pair + '1OriginMm']!
  }
  return metrics
}

const _start = Number(process.argv[2] ?? 1)
const _count = Number(process.argv[3] ?? 1000)
if (
  !Number.isSafeInteger(_start) ||
  !Number.isSafeInteger(_count) ||
  _start < 1 ||
  _count < 1 ||
  _start + _count - 1 > SEED_MAX
)
  throw new Error('種の開始値と件数を確認してください')
loadCathCoreSync(readFileSync('apps/web/src/wasm/sim-cath/sim_cath_bg.wasm'))
const _rows = []
for (let seed = _start; seed < _start + _count; seed++) {
  const { anatomy, aorta } = exploreAnatomy(seed, 'auto')
  const model = new AortaModel(posedAorta({ ...TEST_AORTA, ...aorta }, anatomy.heart))
  try {
    const tree = model.coronaryTree({ ...anatomy, lesions: [] })
    _rows.push({ seed, dominance: anatomy.dominance, ..._measure(tree) })
  } finally {
    model.dispose()
  }
}
if (process.argv.includes('--rows')) {
  console.log(JSON.stringify(_rows))
} else {
  const groups = new Map<string, number[]>()
  for (const row of _rows) {
    for (const [key, value] of Object.entries(row)) {
      if (typeof value !== 'number' || key === 'seed') continue
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key)!.push(value)
    }
  }
  console.log('metric,n,mean,sd,p25,p50,p75')
  for (const [name, values] of groups) {
    values.sort((a, b) => a - b)
    const n = values.length
    const mean = values.reduce((a, b) => a + b, 0) / n
    const sd = Math.sqrt(values.reduce((s, x) => s + (x - mean) ** 2, 0) / n)
    const quantiles = [0.25, 0.5, 0.75].map(q => values[Math.round(q * (n - 1))]!)
    console.log([name, n, ...[mean, sd, ...quantiles].map(x => x.toFixed(2))].join(','))
  }
}
