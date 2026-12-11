/**
 * 最小の glb(glTF 2.0 のバイナリ)を書く。外の道具に頼らない。
 * 「外の面」と「内の面」の 2 つのメッシュが、同じ三角形の並び(indices)を共有する形だけを書く
 */
const _pad = (length, to = 4) => (to - (length % to)) % to

/** @param {{ name: string, positions: Float32Array }[]} meshes  @param {Uint16Array|Uint32Array} indices */
export function writeGlb(meshes, indices, extras) {
  const chunks = []
  const views = []
  let offset = 0
  const push = (array, target) => {
    const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength)
    views.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, target })
    chunks.push(bytes)
    offset += bytes.length
    const pad = _pad(offset)
    if (pad) {
      chunks.push(new Uint8Array(pad))
      offset += pad
    }
    return views.length - 1
  }
  const accessors = []
  const indexView = push(indices, 34963)
  accessors.push({
    bufferView: indexView,
    componentType: indices instanceof Uint32Array ? 5125 : 5123,
    count: indices.length,
    type: 'SCALAR'
  })
  const gltfMeshes = meshes.map(mesh => {
    const view = push(mesh.positions, 34962)
    const min = [Infinity, Infinity, Infinity]
    const max = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < mesh.positions.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], mesh.positions[i + k])
        max[k] = Math.max(max[k], mesh.positions[i + k])
      }
    }
    accessors.push({
      bufferView: view,
      componentType: 5126,
      count: mesh.positions.length / 3,
      type: 'VEC3',
      min,
      max
    })
    return {
      name: mesh.name,
      primitives: [{ attributes: { POSITION: accessors.length - 1 }, indices: 0 }]
    }
  })
  const json = {
    asset: { version: '2.0', generator: 'ce-trainer tools/cath-anatomy', extras },
    scene: 0,
    scenes: [{ nodes: gltfMeshes.map((_, i) => i) }],
    nodes: gltfMeshes.map((mesh, i) => ({ name: mesh.name, mesh: i })),
    meshes: gltfMeshes,
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: offset }]
  }
  let jsonBytes = Buffer.from(JSON.stringify(json), 'utf8')
  jsonBytes = Buffer.concat([jsonBytes, Buffer.alloc(_pad(jsonBytes.length), 0x20)])
  const bin = Buffer.concat(chunks.map(c => Buffer.from(c)))
  const total = 12 + 8 + jsonBytes.length + 8 + bin.length
  const header = Buffer.alloc(12)
  header.writeUInt32LE(0x46546c67, 0)
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(total, 8)
  const chunkHeader = (length, type) => {
    const b = Buffer.alloc(8)
    b.writeUInt32LE(length, 0)
    b.writeUInt32LE(type, 4)
    return b
  }
  return Buffer.concat([
    header,
    chunkHeader(jsonBytes.length, 0x4e4f534a),
    jsonBytes,
    chunkHeader(bin.length, 0x004e4942),
    bin
  ])
}
