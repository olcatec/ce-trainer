/**
 * BodyParts3D の OBJ から、X 線レンダラーの背景の素材(glb)を作る。
 *
 *   node tools/cath-anatomy/build.mjs --source <OBJ を展開した場所>
 *
 * 骨は「外の面(皮質の外)」と「内の面(海綿骨。皮質の厚みだけ内側)」の 2 枚にする(描く側が、外を足し・内の分を引いて殻にする)。
 * 閉じていない部品は止める(厚みの計算で筋が出るため)。入力の OBJ のハッシュを、出力の横の .json に残す
 */
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { writeGlb } from './lib/glb.mjs'
import { checkClosed, innerSurface, readObj, vertexNormals, volume, weld } from './lib/mesh.mjs'

const root = resolve(import.meta.dirname, '..', '..')
const { values } = parseArgs({ options: { source: { type: 'string' } } })
if (!values.source) {
  console.error(
    '使い方: node tools/cath-anatomy/build.mjs --source <OBJ を展開した場所>(README を見る)'
  )
  process.exit(1)
}
const config = JSON.parse(readFileSync(join(import.meta.dirname, 'config.json'), 'utf8'))
const [tx, ty, tz] = config.registration.translate

for (const asset of config.assets) {
  const outer = []
  const inner = []
  const indices = []
  const inputs = []
  for (const part of asset.parts) {
    const path = join(values.source, `${part.file}.obj`)
    const text = readFileSync(path)
    inputs.push({ ...part, sha256: createHash('sha256').update(text).digest('hex') })
    const mesh = weld(readObj(path))
    const closed = checkClosed(mesh)
    if (!closed.closed)
      throw new Error(`${part.name}(${part.file})が閉じていません: ${JSON.stringify(closed)}`)
    if (volume(mesh) <= 0) throw new Error(`${part.name}(${part.file})の面が内向きです`)
    const normals = vertexNormals(mesh)
    const insides = innerSurface(mesh, normals, config.bone.cortexMm, config.bone.maxInsetFraction)
    const base = outer.length / 3
    for (let i = 0; i < mesh.positions.length; i++) {
      const p = mesh.positions[i]
      const q = insides[i]
      outer.push(p[0] + tx, p[1] + ty, p[2] + tz)
      inner.push(q[0] + tx, q[1] + ty, q[2] + tz)
    }
    for (const face of mesh.faces) indices.push(base + face[0], base + face[1], base + face[2])
    console.log(
      `${part.name}: 頂点 ${mesh.positions.length}・面 ${mesh.faces.length}・${(volume(mesh) / 1000).toFixed(1)} cm³`
    )
  }
  const count = outer.length / 3
  const indexArray = count < 65536 ? new Uint16Array(indices) : new Uint32Array(indices)
  const glb = writeGlb(
    [
      { name: 'outer', positions: new Float32Array(outer) },
      { name: 'inner', positions: new Float32Array(inner) }
    ],
    indexArray,
    { credit: config.source.credit, license: config.source.license }
  )
  const out = join(root, asset.out)
  writeFileSync(out, glb)
  writeFileSync(
    out.replace(/\.glb$/, '.json'),
    JSON.stringify(
      {
        source: config.source,
        registration: config.registration,
        bone: config.bone,
        triangles: indices.length / 3,
        bytes: glb.length,
        sha256: createHash('sha256').update(glb).digest('hex'),
        parts: inputs
      },
      null,
      2
    ) + '\n'
  )
  console.log(`${asset.out}: 三角形 ${indices.length / 3}・${(glb.length / 1024).toFixed(0)} KB`)
}
