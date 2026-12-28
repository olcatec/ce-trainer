// 元のGLBや判定用の外形には書き込まない。変換用ライブラリはブラウザに配信しない。
import assert from 'node:assert/strict'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, KHRDracoMeshCompression } from '@gltf-transform/extensions'
import draco from 'draco3dgltf'
import { MeshoptSimplifier } from 'meshoptimizer'
import { BufferAttribute, BufferGeometry, Mesh } from 'three'
import { isolateHousing } from '../apps/web/src/sim/cleaning/housing.ts'
import { compareModels } from './cleaning-mobile-quality.mjs'
import { bakeSurfaces } from './cleaning-surfaces.mjs'
import { compactWebp } from './cleaning-textures.mjs'
import { UNITS } from '../apps/web/src/sim/cleaning/units.ts'

const _directory = new URL('../apps/web/src/sim/cleaning/models/', import.meta.url)

export async function modelNames() {
  const files = await readdir(_directory)
  const ids = files
    .filter(name => name.endsWith('.glb'))
    .map(name => name.slice(0, -4))
    .sort()
  assert.equal(ids.length, 100, '標準版の清拭用GLBが100機種必要です')
  return ids
}

// 複数個体は表示時に切り分ける。単体も表示用の回転が元の頂点に反映されないよう複製する。
function _housing(primitive, id, unit = 0) {
  const indices = new Uint32Array(primitive.getIndices().getArray())
  const geometry = new BufferGeometry()
  geometry.setAttribute(
    'position',
    new BufferAttribute(primitive.getAttribute('POSITION').getArray().slice(), 3)
  )
  geometry.setIndex(new BufferAttribute(indices, 1))
  const mesh = new Mesh(geometry)
  mesh.material.name = primitive.getMaterial().getName()
  isolateHousing(mesh, id, unit)
  return mesh
}

function _lockBounds(locked, positions, indices) {
  for (let axis = 0; axis < 3; axis++) {
    let min = 3 * indices[0] + axis,
      max = min
    for (const i of indices) {
      const k = 3 * i + axis
      if (positions[k] < positions[min]) min = k
      if (positions[k] > positions[max]) max = k
    }
    locked[Math.floor(min / 3)] = locked[Math.floor(max / 3)] = 1
  }
}

function _simplify(primitive, id, precise) {
  const mesh = UNITS[id] ? null : _housing(primitive, id)
  let indices = mesh
    ? mesh.geometry.index.array
    : new Uint32Array(primitive.getIndices().getArray())
  if (mesh?.visible === false || !indices.length) {
    primitive.dispose()
    return
  }
  // 法線・UVの不連続な境界を保ち、細かいボタン等はそのまま残す。
  if (indices.length > 3 * 64) {
    const positions = primitive.getAttribute('POSITION').getArray()
    const normals = primitive.getAttribute('NORMAL').getArray()
    const uv = primitive.getAttribute('TEXCOORD_0')?.getArray()
    const weights = uv ? [0.02, 0.02, 0.02, 0.05, 0.05] : [0.02, 0.02, 0.02]
    const attributes = new Float32Array((positions.length / 3) * weights.length)
    for (let i = 0; i < positions.length / 3; i++) {
      attributes.set(normals.subarray(3 * i, 3 * i + 3), i * weights.length)
      if (uv) attributes.set(uv.subarray(2 * i, 2 * i + 2), i * weights.length + 3)
    }
    // 外接箱の端にある頂点を固定し、清拭用の外形と寸法を揃える。
    const locked = new Uint8Array(positions.length / 3)
    _lockBounds(locked, positions, indices)
    // 複数個体が同じメッシュに入った場合、全体の端にない外装も個体ごとに保護する。
    for (const unit of UNITS[id]?.keys() ?? []) {
      const part = _housing(primitive, id, unit)
      if (part.visible)
        _lockBounds(locked, part.geometry.getAttribute('position').array, part.geometry.index.array)
    }
    const [reduced] = MeshoptSimplifier.simplifyWithAttributes(
      indices,
      positions,
      3,
      attributes,
      weights.length,
      weights,
      locked,
      Math.floor((indices.length / 3) * 0.45) * 3,
      precise ? 0.00018 : 0.00085
    )
    indices = reduced
  }
  // 一部の材質で同じアクセサを参照しているため、詰め直した配列は別に作る。
  const [remap, count] = MeshoptSimplifier.compactMesh(indices)
  for (const name of primitive.listSemantics()) {
    const original = primitive.getAttribute(name)
    const data = original.getArray()
    const width = original.getElementSize()
    const compact = new Float32Array(count * width)
    for (let i = 0; i < remap.length; i++) {
      if (remap[i] < count) compact.set(data.subarray(i * width, (i + 1) * width), remap[i] * width)
    }
    primitive.setAttribute(name, original.clone().setArray(compact))
  }
  primitive.setIndices(primitive.getIndices().clone().setArray(indices))
}

async function _convert(io, bytes, id, precise) {
  const doc = await io.readBinary(bytes)
  const root = doc.getRoot()
  for (const node of root.listNodes()) {
    if (node.getName().startsWith('anim')) node.setMesh(null)
  }
  for (const mesh of root.listMeshes()) {
    const unused = mesh.listParents().length === 1
    for (const primitive of mesh.listPrimitives()) {
      if (unused) primitive.dispose()
      else _simplify(primitive, id, precise)
    }
    if (!mesh.listPrimitives().length) mesh.dispose()
  }
  for (const property of [
    ...root.listAccessors(),
    ...root.listMaterials(),
    ...root.listTextures()
  ]) {
    if (property.listParents().length === 1) property.dispose()
  }
  for (const texture of root.listTextures()) {
    const image = texture.getImage()
    const ao = texture.getName() === 'occlusion'
    const result = await compactWebp(image, ao ? 512 : 768, ao ? 70 : 86)
    if (result !== image) texture.setImage(result).setMimeType('image/webp')
  }
  doc
    .createExtension(KHRDracoMeshCompression)
    .setRequired(true)
    .setEncoderOptions({
      quantizationBits: { POSITION: precise ? 16 : 14, NORMAL: 8, TEX_COORD: 12 }
    })
  return io.writeBinary(doc)
}

export async function buildMobileModels(names, surfaces = {}) {
  const source = fileURLToPath(_directory)
  const output = new URL('mobile/', _directory)
  const ids = names ?? (await modelNames())
  // 一括取り込みですでに投影した追加機種の外形を再利用。
  const missing = ids.filter(id => !Object.hasOwn(surfaces, id))
  const standard = { ...surfaces, ...(await bakeSurfaces(source, missing)) }
  await MeshoptSimplifier.ready
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'draco3d.decoder': await draco.createDecoderModule({}),
    'draco3d.encoder': await draco.createEncoderModule({})
  })
  await mkdir(output, { recursive: true })
  let targets = ids
  for (const precise of [false, true]) {
    // 差のある機種だけ標準版から再生成し、再圧縮による劣化を避ける。
    for (const id of targets) {
      const bytes = await readFile(new URL(id + '.glb', _directory))
      const mobile = await _convert(io, bytes, id, precise)
      assert(mobile.length < bytes.length, id)
      await writeFile(new URL('mobile-' + id + '.glb', output), mobile)
      console.log(id, bytes.length, '→', mobile.length, 'bytes')
    }
    const phone = await bakeSurfaces(fileURLToPath(output), targets, 'mobile-')
    const mismatches = compareModels(targets, standard, phone)
    if (!mismatches.size) return
    if (precise) throw Error([...mismatches.values()].join('\n'))
    targets = [...mismatches.keys()]
    console.log('外形の精度を上げて再生成', targets.length, '機種')
  }
}

if (import.meta.main) await buildMobileModels()
