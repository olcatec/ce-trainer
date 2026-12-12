/**
 * BodyParts3D の OBJ から、X 線レンダラーの背景の素材を作る。
 *
 *   npm run cath:anatomy -- --source <OBJ を展開した場所>
 *
 * 素材の種類(config.json の assets[].kind):
 * - bone: 骨。「外の面(皮質の外)」と「内の面(海綿骨。皮質の厚みだけ内側)」の 2 枚(描く側が、外を足し・内の分を引いて殻にする)
 * - air: 空気(気管)。外の面だけ
 * - soft: 肺の中の軟部(肺の血管)。外の面だけ。部品が多いものは partsOf(概念)から配布元の表で引く。
 *   tips を付けると、部品ごとの末端(肺門からいちばん遠い点)を .json に書く(肺紋理の細い枝の根)
 * - points: 描かない。胸腔の壁や横隔膜の点として、胸腔の高さの表(cavity)を作るのに使う
 * 閉じていない部品は止める(厚みの計算で筋が出るため。points は除く)。面は短い辺からつぶして軽くする(閉じたまま)。
 * 入力の OBJ のハッシュを、出力の横の .json に残す
 */
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { buildCavity } from './lib/cavity.mjs'
import { writeGlb } from './lib/glb.mjs'
import {
  checkClosed,
  innerSurface,
  readObj,
  smoothTip,
  vertexNormals,
  volume,
  weld
} from './lib/mesh.mjs'
import { simplify } from './lib/simplify.mjs'
import { vesselTips } from './lib/tips.mjs'

const root = resolve(import.meta.dirname, '..', '..')
const { values } = parseArgs({ options: { source: { type: 'string' } } })
if (!values.source) {
  console.error('使い方: npm run cath:anatomy -- --source <OBJ を展開した場所>(README を見る)')
  process.exit(1)
}
const config = JSON.parse(readFileSync(join(import.meta.dirname, 'config.json'), 'utf8'))
const [tx, ty, tz] = config.registration.translate
const scaleY = config.registration.scaleY ?? { factor: 1, pivotY: 0 }
const scaleX = config.registration.scaleX ?? { factor: 1, pivotX: 0 }
// 平行移動のあと、前後(Y)を背骨の前の面を基準に、左右(X)を体の正中を基準に広げる(胸郭を心臓に合わせる)
const move = p => [
  scaleX.pivotX + (p[0] + tx - scaleX.pivotX) * scaleX.factor,
  scaleY.pivotY + (p[1] + ty - scaleY.pivotY) * scaleY.factor,
  p[2] + tz
]
const sha = bytes => createHash('sha256').update(bytes).digest('hex')

/** 素材ごとの、位置合わせ後の点(胸腔の表に使う) */
const pointsById = {}

/** 概念(FMA…)の部品を、配布元の partof_element_parts.txt から引く(部品の多い肺の血管など) */
const partsOf = concepts => {
  const lines = readFileSync(join(values.source, 'partof_element_parts.txt'), 'utf8').split('\n')
  const files = new Map(concepts.map(c => [c.concept, new Set()]))
  for (const line of lines) {
    const [concept, , file] = line.trim().split('\t')
    files.get(concept)?.add(file)
  }
  return concepts.flatMap(c => [...files.get(c.concept)].sort().map(file => ({ ...c, file })))
}

for (const asset of config.assets) {
  const outer = []
  const inner = []
  const indices = []
  const inputs = []
  pointsById[asset.id] = []
  const parts = asset.parts ?? partsOf(asset.partsOf)
  let simplifiedFaces = 0
  /** 部品ごとの頂点(位置合わせ後。末端を求める素材だけ) */
  const partPoints = []
  for (const part of parts) {
    const path = join(values.source, `${part.file}.obj`)
    const text = readFileSync(path)
    inputs.push({ ...part, sha256: sha(text) })
    let mesh = weld(readObj(path))
    if (asset.kind === 'points') {
      pointsById[asset.id].push(...mesh.positions.map(move))
      continue
    }
    const closed = checkClosed(mesh)
    if (!closed.closed) {
      throw new Error(`${part.name}(${part.file})が閉じていません: ${JSON.stringify(closed)}`)
    }
    const edge = part.simplifyMm ?? asset.simplifyMm
    const before = mesh.faces.length
    if (edge) {
      // 細い部品(肺の小さな血管)は、つぶすと面が 2 枚に潰れることがある。そのときは元のまま
      const light = simplify(mesh, edge)
      if (volume(light) > volume(mesh) / 2) mesh = light
    }
    if (!checkClosed(mesh).closed) throw new Error(`${part.name}: 軽くしたら閉じなくなりました`)
    if (volume(mesh) <= 0) throw new Error(`${part.name}(${part.file})の面が内向きです`)
    // 前の端を薄くする部品(肋骨): 前の端(いちばん前の頂点)のくぼみをならし、端に近いほど皮質を薄くする
    const fade = part.anteriorFadeMm ?? asset.anteriorFadeMm
    let scaleAt
    if (fade) {
      const tip = mesh.positions.reduce((best, p) => (p[1] < best[1] ? p : best))
      const smooth = asset.anteriorSmooth
      if (smooth) mesh = smoothTip(mesh, tip, smooth.radiusMm, smooth.iterations)
      if (!checkClosed(mesh).closed || volume(mesh) <= 0)
        throw new Error(`${part.name}: 端をならしたら壊れました`)
      scaleAt = p => {
        const d = Math.hypot(p[0] - tip[0], p[1] - tip[1], p[2] - tip[2])
        const t = Math.min(1, Math.max(0, (d - fade[0]) / (fade[1] - fade[0])))
        return t * t * (3 - 2 * t)
      }
    }
    const insides =
      asset.kind === 'bone'
        ? innerSurface(
            mesh,
            vertexNormals(mesh),
            config.bone.cortexMm,
            config.bone.maxInsetFraction,
            scaleAt
          )
        : null
    const base = outer.length / 3
    if (asset.tips) partPoints.push(mesh.positions.map(move))
    mesh.positions.forEach((p, i) => {
      const moved = move(p)
      outer.push(...moved)
      pointsById[asset.id].push(moved)
      if (insides) inner.push(...move(insides[i]))
    })
    for (const face of mesh.faces) indices.push(base + face[0], base + face[1], base + face[2])
    simplifiedFaces += before - mesh.faces.length
    if (!asset.partsOf)
      console.log(
        `${part.name}: 面 ${before} → ${mesh.faces.length}・${(volume(mesh) / 1000).toFixed(1)} cm³`
      )
  }
  if (asset.partsOf) console.log(`${asset.id}: 部品 ${parts.length}・つぶした面 ${simplifiedFaces}`)
  if (asset.kind === 'points') continue
  const count = outer.length / 3
  const indexArray = count < 65536 ? new Uint16Array(indices) : new Uint32Array(indices)
  const meshes = [{ name: 'outer', positions: new Float32Array(outer) }]
  if (asset.kind === 'bone') meshes.push({ name: 'inner', positions: new Float32Array(inner) })
  const glb = writeGlb(meshes, indexArray, {
    credit: config.source.credit,
    license: config.source.license
  })
  const out = join(root, asset.out)
  writeFileSync(out, glb)
  const record = {
    source: config.source,
    registration: config.registration,
    kind: asset.kind,
    ...(asset.kind === 'bone' ? { bone: config.bone } : {}),
    triangles: indices.length / 3,
    bytes: glb.length,
    sha256: sha(glb),
    // 部品ごとの末端(肺紋理の細い枝の根)と、左右の肺門
    ...(asset.tips ? vesselTips(partPoints, _midline()) : {}),
    parts: inputs
  }
  writeFileSync(out.replace(/\.glb$/, '.json'), JSON.stringify(record, null, 2) + '\n')
  console.log(`${asset.out}: 三角形 ${indices.length / 3}・${(glb.length / 1024).toFixed(0)} KB`)
}

/** 脊椎の頂点の x の平均(正中の目安) */
function _midline() {
  const spine = pointsById.spine
  return spine.reduce((s, p) => s + p[0], 0) / spine.length
}

// 胸腔(肺の入る所)の高さの表
const c = config.cavity
const cavity = buildCavity(
  {
    ribs: pointsById[c.ribs],
    walls: c.walls.flatMap(id => pointsById[id]),
    diaphragm: pointsById[c.diaphragm]
  },
  c
)
const ribs = pointsById[c.ribs]
const spine = pointsById.spine
const round = v => Math.round(v * 10) / 10
const range = k => [Math.min(...ribs.map(p => p[k])), Math.max(...ribs.map(p => p[k]))].map(round)
const cavityRecord = {
  source: config.source,
  registration: config.registration,
  note: '胸腔の高さの表。柱 (x0 + i·step, y0 + j·step) ごとに、肺の入る高さの上と下(mm)。上 = 下の柱は空',
  x0: cavity.x0,
  y0: cavity.y0,
  nx: cavity.nx,
  ny: cavity.ny,
  stepMm: cavity.stepMm,
  top: [...cavity.top].map(round),
  bottom: [...cavity.bottom].map(round),
  // 胸郭の外の大きさ(体幹の目安)と、脊椎の中心の x(縦隔の真ん中の目安)
  ribBounds: [0, 1, 2].map(range),
  midlineX: round(_midline())
}
writeFileSync(join(root, c.out), JSON.stringify(cavityRecord) + '\n')
const filled = cavity.top.filter((t, k) => t > cavity.bottom[k]).length
console.log(`${c.out}: 柱 ${cavity.nx}×${cavity.ny}(肺のある柱 ${filled})・輪切り ${cavity.slices}`)
