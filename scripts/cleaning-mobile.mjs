// 元のGLBや判定用の外形には書き込まない。変換用ライブラリはブラウザに配信しない。
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, KHRDracoMeshCompression } from '@gltf-transform/extensions'
import draco from 'draco3dgltf'
import { MeshoptSimplifier } from 'meshoptimizer'
import { BufferAttribute, BufferGeometry, Mesh } from 'three'
import { isolateHousing } from '../apps/web/src/sim/cleaning/housing.ts'
import { compactWebp } from './cleaning-textures.mjs'
import { MOBILE_MODELS } from '../apps/web/src/sim/cleaning/mobileModels.ts'

// 操作面の向きが変わる体温計は3本を一緒に残し、従来通り表示時に切り分ける。
function _visibleIndices(primitive, id) {
  const geometry = new BufferGeometry()
  geometry.setAttribute(
    'position',
    new BufferAttribute(primitive.getAttribute('POSITION').getArray(), 3)
  )
  geometry.setIndex(new BufferAttribute(primitive.getIndices().getArray(), 1))
  const mesh = new Mesh(geometry)
  mesh.material.name = primitive.getMaterial().getName()
  if (id !== 'thermometer') isolateHousing(mesh, id)
  return mesh.visible ? new Uint32Array(geometry.index.array) : new Uint32Array()
}

function _simplify(primitive, id) {
  let indices = _visibleIndices(primitive, id)
  if (!indices.length) {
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
    const [reduced] = MeshoptSimplifier.simplifyWithAttributes(
      indices,
      positions,
      3,
      attributes,
      weights.length,
      weights,
      locked,
      Math.floor((indices.length / 3) * 0.45) * 3,
      0.00085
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

async function _convert(io, bytes, id) {
  const doc = await io.readBinary(bytes)
  const root = doc.getRoot()
  for (const node of root.listNodes()) {
    if (node.getName().startsWith('anim')) node.setMesh(null)
  }
  for (const mesh of root.listMeshes()) {
    const unused = mesh.listParents().length === 1
    for (const primitive of mesh.listPrimitives()) {
      if (unused) primitive.dispose()
      else _simplify(primitive, id)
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
      quantizationBits: { POSITION: 14, NORMAL: 8, TEX_COORD: 12 }
    })
  return io.writeBinary(doc)
}

export async function buildMobileModels() {
  await MeshoptSimplifier.ready
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'draco3d.decoder': await draco.createDecoderModule({}),
    'draco3d.encoder': await draco.createEncoderModule({})
  })
  const directory = new URL('../apps/web/src/sim/cleaning/models/', import.meta.url)
  await mkdir(new URL('mobile/', directory), { recursive: true })
  for (const id of MOBILE_MODELS) {
    const bytes = await readFile(new URL(id + '.glb', directory))
    const mobile = await _convert(io, bytes, id)
    assert(mobile.length < bytes.length, id)
    await writeFile(new URL('mobile/mobile-' + id + '.glb', directory), mobile)
    console.log(id, bytes.length, '→', mobile.length, 'bytes')
  }
}

if (import.meta.main) await buildMobileModels()
