import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import spineInfo from '../assets/spine.json'

const _bytes = readFileSync(fileURLToPath(new URL('../assets/spine.glb', import.meta.url)))

/** glb の JSON の部分と、バイナリの部分を読む */
function _readGlb(buffer: Buffer) {
  const jsonLength = buffer.readUInt32LE(12)
  const json = JSON.parse(buffer.subarray(20, 20 + jsonLength).toString('utf8'))
  const bin = buffer.subarray(20 + jsonLength + 8)
  const accessor = (index: number) => {
    const info = json.accessors[index]
    const view = json.bufferViews[info.bufferView]
    const slice = bin.subarray(view.byteOffset, view.byteOffset + view.byteLength)
    const copy = new Uint8Array(slice).buffer
    if (info.componentType === 5126) return new Float32Array(copy)
    return info.componentType === 5125 ? new Uint32Array(copy) : new Uint16Array(copy)
  }
  return { json, accessor }
}

describe('胸椎の素材(BodyParts3D)', () => {
  it('記録(spine.json)のハッシュ・大きさと一致し、出典が入っている', () => {
    expect(createHash('sha256').update(_bytes).digest('hex')).toBe(spineInfo.sha256)
    expect(_bytes.length).toBe(spineInfo.bytes)
    expect(spineInfo.source.license).toBe('CC BY 4.0')
    expect(spineInfo.source.credit).toContain('BodyParts3D')
    expect(spineInfo.parts).toHaveLength(12)
    // 素材は大きくしすぎない(背景全体で 1 MB 以下の予定)
    expect(_bytes.length).toBeLessThan(600 * 1024)
  })

  it('外の面と内の面は同じ三角形の並びで、どの辺も 2 つの面に使われる(閉じている)', () => {
    const { json, accessor } = _readGlb(_bytes)
    const names = json.meshes.map((mesh: { name: string }) => mesh.name)
    expect(names).toEqual(['outer', 'inner'])
    const outerPrimitive = json.meshes[0].primitives[0]
    const innerPrimitive = json.meshes[1].primitives[0]
    expect(outerPrimitive.indices).toBe(innerPrimitive.indices)
    const indices = accessor(outerPrimitive.indices)
    expect(indices.length / 3).toBe(spineInfo.triangles)
    const edges = new Map<string, number>()
    for (let i = 0; i < indices.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        const a = indices[i + k]!
        const b = indices[i + ((k + 1) % 3)]!
        const key = a < b ? `${a},${b}` : `${b},${a}`
        edges.set(key, (edges.get(key) ?? 0) + 1)
      }
    }
    expect([...edges.values()].every(count => count === 2)).toBe(true)
  })

  it('内の面は外の面より内側(皮質の厚み以下)で、胸椎は仮の場面の背中側にある', () => {
    const { json, accessor } = _readGlb(_bytes)
    const outer = accessor(json.meshes[0].primitives[0].attributes.POSITION) as Float32Array
    const inner = accessor(json.meshes[1].primitives[0].attributes.POSITION) as Float32Array
    expect(inner.length).toBe(outer.length)
    let moved = 0
    for (let i = 0; i < outer.length; i += 3) {
      const d = Math.hypot(
        outer[i]! - inner[i]!,
        outer[i + 1]! - inner[i + 1]!,
        outer[i + 2]! - inner[i + 2]!
      )
      expect(d).toBeLessThanOrEqual(spineInfo.bone.cortexMm + 1e-4)
      if (d > 0.5) moved++
    }
    expect(moved / (outer.length / 3)).toBeGreaterThan(0.5)
    const [min, max] = [
      json.accessors[json.meshes[0].primitives[0].attributes.POSITION].min,
      json.accessors[json.meshes[0].primitives[0].attributes.POSITION].max
    ]
    // 背中側(+Y)にあり、上下に約 30 cm(第 1〜第 12 胸椎)
    expect(min[1]).toBeGreaterThan(10)
    expect(max[2] - min[2]).toBeGreaterThan(280)
    expect(max[2] - min[2]).toBeLessThan(360)
  })
})
