import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { mediastinumBalls } from '../anatomy/mediastinum'
import cavityData from '@/sim/shared/xray/assets/cavity.json'
import { TEST_AORTA } from '../spike/testAorta'

/** glb の最初のメッシュの頂点(x, y, z の並び) */
function _positions(name: string): Float32Array {
  const buffer = readFileSync(
    fileURLToPath(new URL(`../../shared/xray/assets/${name}.glb`, import.meta.url))
  )
  const jsonLength = buffer.readUInt32LE(12)
  const json = JSON.parse(buffer.subarray(20, 20 + jsonLength).toString('utf8'))
  const bin = buffer.subarray(20 + jsonLength + 8)
  const accessor = json.accessors[json.meshes[0].primitives[0].attributes.POSITION]
  const view = json.bufferViews[accessor.bufferView]
  const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0)
  return new Float32Array(new Uint8Array(bin.subarray(start, start + accessor.count * 12)).buffer)
}

describe('縦隔の構造(肺を抜く管)', () => {
  const midlineX = cavityData.midlineX
  const balls = mediastinumBalls(TEST_AORTA, _positions('airway'), _positions('spine'), midlineX)
  const inside = (x: number, y: number, z: number) =>
    balls.some(([cx, cy, cz, r]) => (x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2 < r * r)
  /** 高さ z0〜z1 の球の、左右の端(X の最小と最大) */
  const width = (z0: number, z1: number) => {
    let right = Infinity
    let left = -Infinity
    for (const [cx, , cz, r] of balls) {
      if (cz < z0 || cz > z1) continue
      right = Math.min(right, cx - r)
      left = Math.max(left, cx + r)
    }
    return [right - midlineX, left - midlineX] as const
  }

  it('気管・下行大動脈・上行大動脈の中心は管の中', () => {
    expect(inside(-11, 18, 100)).toBe(true)
    expect(inside(...(TEST_AORTA.centerline[6] as [number, number, number]))).toBe(true)
    expect(inside(...(TEST_AORTA.centerline[0] as [number, number, number]))).toBe(true)
    expect(balls.length).toBeLessThan(3000)
  })

  it('縦隔の幅: 右は上大静脈、左は大動脈弓が端(成人の正面像で、正中から 3〜7 cm)', () => {
    const [right, left] = width(70, 95)
    expect(-right).toBeGreaterThan(30)
    expect(-right).toBeLessThan(70)
    expect(left).toBeGreaterThan(30)
    expect(left).toBeLessThan(70)
  })

  it('胸椎の前の、真ん中より後ろ(食道・奇静脈の所)は管がある', () => {
    expect(inside(midlineX + 4, 45, 20)).toBe(true)
  })
})
