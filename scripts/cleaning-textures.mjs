// 取り込み時にだけ実行する。Dracoの頂点・面、材質や個体を分ける名前はそのまま使う。
import assert from 'node:assert/strict'
import sharp from 'sharp'

export async function compactWebp(input, edge, quality) {
  const data = await sharp(input)
    .resize(edge, edge, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality, alphaQuality: 100 })
    .toBuffer()
  return data.length < input.length ? data : input
}

export function compactPoster(bytes, preview) {
  return compactWebp(bytes, preview ? 960 : 384, 83)
}

function _pad(bytes) {
  return (4 - (bytes % 4)) % 4
}

export async function compactModel(bytes) {
  const end = 20 + bytes.readUInt32LE(12)
  const model = JSON.parse(bytes.toString('utf8', 20, end))
  const bin = bytes.subarray(end + 8)
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF')
  assert.equal(bytes.readUInt32LE(4), 2)
  assert.equal(bytes.readUInt32LE(8), bytes.length)
  assert.equal(bytes.readUInt32LE(end), bin.length)
  assert.equal(bytes.readUInt32LE(end + 4), 0x004e4942)
  assert.equal(model.buffers.length, 1)
  if (!model.extensionsRequired?.includes('EXT_texture_webp')) return bytes
  const replacements = new Map()
  for (const [index, image] of model.images.entries()) {
    const view = model.bufferViews[image.bufferView]
    const start = view.byteOffset ?? 0
    const original = bin.subarray(start, start + view.byteLength)
    // 陰影のマップと、文字を含む表示面を別の品質で縮小する。
    const data =
      image.name === 'occlusion'
        ? await compactWebp(original, 768, 75)
        : await compactWebp(original, 1024, 90)
    if (data === original) continue
    replacements.set(image.bufferView, data)
    image.mimeType = 'image/webp'
    for (const texture of model.textures) {
      if (texture.source !== index) continue
      texture.extensions ??= {}
      texture.extensions.EXT_texture_webp = { source: index }
      delete texture.source
    }
  }
  if (!replacements.size) return bytes
  const parts = []
  let offset = 0
  for (const [index, view] of model.bufferViews.entries()) {
    assert.equal(view.buffer, 0)
    const start = view.byteOffset ?? 0
    assert(start + view.byteLength <= bin.length)
    const part = replacements.get(index) ?? bin.subarray(start, start + view.byteLength)
    view.byteOffset = offset
    view.byteLength = part.length
    const padding = _pad(part.length)
    parts.push(part, Buffer.alloc(padding))
    offset += part.length + padding
  }
  model.buffers[0].byteLength = offset
  const json = Buffer.from(JSON.stringify(model))
  const padding = Buffer.alloc(_pad(json.length), 32)
  const header = Buffer.from(bytes.subarray(0, 20))
  const chunk = Buffer.from(bytes.subarray(end, end + 8))
  const length = 28 + json.length + padding.length + offset
  if (length >= bytes.length) return bytes
  header.writeUInt32LE(length, 8)
  header.writeUInt32LE(json.length + padding.length, 12)
  chunk.writeUInt32LE(offset)
  return Buffer.concat([header, json, padding, chunk, ...parts])
}
