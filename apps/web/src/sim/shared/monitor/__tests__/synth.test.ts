import { describe, expect, it } from 'vitest'
import { startSynth, synthBlock, type SynthInput } from '../synth'

const STEP = 4

function run(input: SynthInput, ms: number) {
  return synthBlock(startSynth(input.hrBpm, input.seed), input, STEP, ms / STEP)
}

/** R 波(しきい値を上に越えた回数) */
function countBeats(ecg: Float32Array): number {
  let beats = 0
  for (let i = 1; i < ecg.length; i++) {
    if ((ecg[i - 1] ?? 0) < 0.6 && (ecg[i] ?? 0) >= 0.6) beats++
  }
  return beats
}

describe('表示だけの波形', () => {
  it('同じ seed・同じ入力なら同じ形・seed が違えば違う形', () => {
    const input = { hrBpm: 80, seed: 7, abp: { sys: 120, dia: 70 } }
    const a = run(input, 10_000)
    const b = run(input, 10_000)
    expect(Array.from(a.ecg)).toEqual(Array.from(b.ecg))
    expect(Array.from(a.abp)).toEqual(Array.from(b.abp))
    expect(Array.from(a.pleth)).toEqual(Array.from(b.pleth))
    const c = run({ ...input, seed: 8 }, 10_000)
    expect(Array.from(c.ecg)).not.toEqual(Array.from(a.ecg))
  })

  it('分けて作っても続けて作っても同じ(時計を引き継ぐ)', () => {
    const input = { hrBpm: 95, seed: 3, abp: { sys: 110, dia: 60 } }
    const whole = run(input, 4000)
    const first = synthBlock(startSynth(95, 3), input, STEP, 300)
    const second = synthBlock(first.clock, input, STEP, 700)
    expect([...first.ecg, ...second.ecg]).toEqual(Array.from(whole.ecg))
  })

  it.each([40, 72, 120, 180])('心拍数 %i/分 で 1 分の拍の数が合う', hr => {
    const beats = countBeats(run({ hrBpm: hr, seed: 11 }, 60_000).ecg)
    expect(Math.abs(beats - hr)).toBeLessThanOrEqual(1)
  })

  it('動脈圧の最高・最低が S/D に合う(呼吸の揺れが無いとき)', () => {
    const { abp } = run({ hrBpm: 75, seed: 5, abp: { sys: 132, dia: 68 } }, 10_000)
    // 最初の拍の立ち上がりの前は拡張期のまま
    const settled = abp.slice(500)
    expect(Math.max(...settled)).toBeCloseTo(132, 0)
    expect(Math.min(...settled)).toBeCloseTo(68, 0)
  })

  it('胸腔内圧を渡したときだけ動脈圧が揺れる', () => {
    const base = { hrBpm: 75, seed: 5, abp: { sys: 120, dia: 70 } }
    const count = 1000
    const swing = new Float32Array(count).fill(8)
    const still = synthBlock(startSynth(75, 5), base, STEP, count)
    const moved = synthBlock(startSynth(75, 5), { ...base, thoracicMmHg: swing }, STEP, count)
    moved.abp.forEach((value, i) => expect(value - (still.abp[i] ?? 0)).toBeCloseTo(8, 4))
  })

  it('心拍数が無ければ平ら・動脈圧が無ければ NaN', () => {
    const { ecg, abp, pleth } = run({ seed: 1 }, 2000)
    expect(ecg.every(v => v === 0)).toBe(true)
    expect(pleth.every(v => v === 0)).toBe(true)
    expect(abp.every(v => Number.isNaN(v))).toBe(true)
  })

  it('脈波は 0〜大きさの間', () => {
    const { pleth } = run({ hrBpm: 70, seed: 2, plethAmp: 0.6 }, 6000)
    expect(Math.min(...pleth)).toBeGreaterThanOrEqual(0)
    expect(Math.max(...pleth)).toBeLessThanOrEqual(0.6 + 1e-6)
    expect(Math.max(...pleth)).toBeGreaterThan(0.55)
  })
})
