import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  buildLungGeometry,
  heartColumns,
  lungLayers,
  subtract,
  type Cavity
} from '../anatomy/lungs'
import cavityData from '@/sim/shared/xray/assets/cavity.json'

const _file = (name: string) =>
  fileURLToPath(new URL(`../../shared/xray/assets/${name}`, import.meta.url))
const _record = (name: string) => JSON.parse(readFileSync(_file(name), 'utf8'))

/** glb の JSON の部分と、バイナリの部分を読む */
function _readGlb(buffer: Buffer) {
  const jsonLength = buffer.readUInt32LE(12)
  const json = JSON.parse(buffer.subarray(20, 20 + jsonLength).toString('utf8'))
  const bin = buffer.subarray(20 + jsonLength + 8)
  const accessor = (index: number) => {
    const info = json.accessors[index]
    const view = json.bufferViews[info.bufferView]
    const copy = new Uint8Array(bin.subarray(view.byteOffset, view.byteOffset + view.byteLength))
      .buffer
    if (info.componentType === 5126) return new Float32Array(copy)
    return info.componentType === 5125 ? new Uint32Array(copy) : new Uint16Array(copy)
  }
  return { json, accessor }
}

/** どの辺も、ちょうど 2 つの面に使われる */
function _closed(indices: ArrayLike<number>): boolean {
  const edges = new Map<string, number>()
  for (let i = 0; i < indices.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const a = indices[i + k]!
      const b = indices[i + ((k + 1) % 3)]!
      const key = a < b ? `${a},${b}` : `${b},${a}`
      edges.set(key, (edges.get(key) ?? 0) + 1)
    }
  }
  return [...edges.values()].every(count => count === 2)
}

describe('胸部の素材(BodyParts3D)', () => {
  for (const name of ['spine', 'ribs', 'shoulder', 'airway']) {
    it(`${name}: 記録と一致し、閉じている。骨は内の面が皮質の厚み以内`, () => {
      const bytes = readFileSync(_file(`${name}.glb`))
      const record = _record(`${name}.json`)
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(record.sha256)
      expect(bytes.length).toBe(record.bytes)
      expect(record.source.license).toBe('CC BY 4.0')
      expect(record.source.credit).toContain('BodyParts3D')
      const { json, accessor } = _readGlb(bytes)
      const outerPrimitive = json.meshes[0].primitives[0]
      const indices = accessor(outerPrimitive.indices)
      expect(indices.length / 3).toBe(record.triangles)
      expect(_closed(indices)).toBe(true)
      if (record.kind === 'bone') {
        const outer = accessor(outerPrimitive.attributes.POSITION) as Float32Array
        const inner = accessor(json.meshes[1].primitives[0].attributes.POSITION) as Float32Array
        expect(json.meshes[1].primitives[0].indices).toBe(outerPrimitive.indices)
        for (let i = 0; i < outer.length; i += 3) {
          const d = Math.hypot(
            outer[i]! - inner[i]!,
            outer[i + 1]! - inner[i + 1]!,
            outer[i + 2]! - inner[i + 2]!
          )
          // 胸郭を前後に広げた分(registration.scaleY)だけ、皮質の厚みも前後に伸びる
          const stretch = record.registration.scaleY?.factor ?? 1
          expect(d).toBeLessThanOrEqual(record.bone.cortexMm * stretch + 1e-4)
        }
      }
    })
  }

  it('素材は合わせて 1 MB 以下(スマホの読み込み)', () => {
    const total = ['spine', 'ribs', 'shoulder', 'airway'].reduce(
      (sum, name) => sum + readFileSync(_file(`${name}.glb`)).length,
      readFileSync(_file('cavity.json')).length
    )
    expect(total).toBeLessThan(1024 * 1024)
  })
})

describe('肺(胸腔の表から作る)', () => {
  const cavity = cavityData as unknown as Cavity

  it('胸腔は左右にあり、肺尖は上、横隔膜は下にある', () => {
    let left = 0
    let right = 0
    for (let j = 0; j < cavity.ny; j++) {
      for (let i = 0; i < cavity.nx; i++) {
        const k = j * cavity.nx + i
        if (cavity.top[k]! - cavity.bottom[k]! < 20) continue
        if (cavity.x0 + i * cavity.stepMm > cavity.midlineX) left++
        else right++
      }
    }
    expect(left).toBeGreaterThan(300)
    expect(right).toBeGreaterThan(300)
    expect(Math.max(...cavity.top)).toBeGreaterThan(Math.max(...cavity.bottom) + 50)
  })

  it('肺のメッシュは 2 層とも閉じていて、縦隔の球の所は空。球の上と下に肺が分かれ、心臓の高さは抜かない', () => {
    const { nx, ny, x0, y0, stepMm } = cavity
    const column = (x: number, y: number) =>
      Math.round((y - y0) / stepMm) * nx + Math.round((x - x0) / stepMm)
    // 胸腔の高さ −62〜84 の柱 (−10, 0) に、高さ 10 の球。柱 (−10, −40) には心臓(高さ −40〜20)と、それを包む球
    const heart = new Float32Array([-10, -40, -40, -10, -40, 20])
    const balls = [
      [-10, 0, 10, 12],
      [-10, -40, -10, 40]
    ] as const
    const geometry = buildLungGeometry(
      cavity,
      lungLayers(cavity, heartColumns(cavity, heart), balls)
    )
    expect(_closed(geometry.index!.array)).toBe(true)
    const z = geometry.getAttribute('position').array
    const n = nx * ny
    const at = (sheet: number, k: number) => z[(sheet * n + k) * 3 + 2]!
    for (let k = 0; k < n; k++) {
      expect(at(0, k) - at(1, k)).toBeGreaterThanOrEqual(-1e-3)
      expect(at(2, k) - at(3, k)).toBeGreaterThanOrEqual(-1e-3)
      // 上の層は下の層より上
      expect(at(3, k)).toBeGreaterThanOrEqual(at(0, k) - 1e-3)
    }
    const split = column(-10, 0)
    // 輪切りの間隔(2 mm)の誤差まで
    expect(Math.abs(at(0, split) + 2)).toBeLessThanOrEqual(2)
    expect(Math.abs(at(3, split) - 22)).toBeLessThanOrEqual(2)
    expect(at(2, split)).toBeCloseTo(cavity.top[split]!, 0)
    const kept = column(-10, -40)
    // 球が心臓を包んでも、心臓の高さ(となりの柱へ広げた分を含む)の肺は残る
    const covers = (top: number, bottom: number) => bottom <= -40 + 1e-3 && top >= 20 - 1e-3
    expect(covers(at(0, kept), at(1, kept)) || covers(at(2, kept), at(3, kept))).toBe(true)
  })

  it('区間の引き算: 心臓の範囲は抜かず、薄い区間は捨てる', () => {
    expect(subtract(0, 100, [[20, 30]], null)).toEqual([
      [0, 20],
      [30, 100]
    ])
    expect(subtract(0, 100, [[20, 30]], [25, 60])).toEqual([
      [0, 20],
      [25, 100]
    ])
    expect(subtract(0, 100, [[-10, 99]], null)).toEqual([])
    expect(
      subtract(
        0,
        100,
        [
          [10, 40],
          [30, 99]
        ],
        null
      )
    ).toEqual([[0, 10]])
  })
})
