/**
 * 表示だけの波形(心電図・動脈圧・脈波)を、数値から作る純粋な関数。
 * 3 本は同じ拍の時計を使う(R 波 → 動脈圧の立ち上がり → 脈波の立ち上がりの順)。
 * 乱数は seed と拍の番号から決める(Math.random を使わない)ので、同じ seed・同じ入力なら同じ形になる。
 * 心拍数が変わったら、次の拍から新しい長さにする
 */
import { ecgShape, PULSE_DELAY_MS, pressureShape, rPeakMs } from './synthShapes'

/** 拍の時計(次の呼び出しに渡す) */
export interface SynthClock {
  beat: number
  msInBeat: number
  periodMs: number
  prevPeriodMs: number
}

export interface SynthInput {
  /** 心拍数(/分)。0 か無ければ平らにする */
  hrBpm?: number
  seed: number
  /** 動脈圧の収縮期・拡張期(mmHg)。無ければ動脈圧は NaN(描かない) */
  abp?: { sys: number; dia: number }
  /** 脈波の大きさ(0〜1。既定 1) */
  plethAmp?: number
  /** 呼吸で動脈圧に足す胸腔内圧(mmHg。1 点ごと)。渡さなければ揺れない */
  thoracicMmHg?: ArrayLike<number>
}

export interface SynthBlock {
  clock: SynthClock
  ecg: Float32Array
  abp: Float32Array
  pleth: Float32Array
}

/** seed と拍の番号から 0〜1 の数を 2 つ(mulberry32) */
export function beatRandom(seed: number, beat: number, salt = 0): number {
  let a = (seed ^ Math.imul(beat + 1, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca6b)) >>> 0
  a = (a + 0x6d2b79f5) >>> 0
  let t = Math.imul(a ^ (a >>> 15), 1 | a)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/** 拍の長さ(ms)。拍ごとに ±1.5 % ゆらす */
export function beatPeriodMs(hrBpm: number, seed: number, beat: number): number {
  return (60000 / hrBpm) * (1 + 0.03 * (beatRandom(seed, beat) - 0.5))
}

/** 最初の拍の時計 */
export function startSynth(hrBpm: number | undefined, seed: number): SynthClock {
  const period = hrBpm && hrBpm > 0 ? beatPeriodMs(hrBpm, seed, 0) : 1000
  return { beat: 0, msInBeat: 0, periodMs: period, prevPeriodMs: period }
}

function _pressure(clock: SynthClock, delayMs: number, rise: number, notch: number): number {
  let t = clock.msInBeat - rPeakMs(clock.periodMs) - delayMs
  let period = clock.periodMs
  if (t < 0) {
    t += clock.prevPeriodMs
    period = clock.prevPeriodMs
  }
  return pressureShape(t, period, rise, notch)
}

/** `count` 点(`sampleMs` ごと)を作る。入力も時計も書き換えない */
export function synthBlock(
  start: SynthClock,
  input: SynthInput,
  sampleMs: number,
  count: number
): SynthBlock {
  const ecg = new Float32Array(count)
  const abp = new Float32Array(count)
  const pleth = new Float32Array(count)
  const clock = { ...start }
  const beating = input.hrBpm !== undefined && input.hrBpm > 0
  for (let i = 0; i < count; i++) {
    if (beating) {
      const rAmp = 1 + 0.08 * (beatRandom(input.seed, clock.beat, 1) - 0.5)
      ecg[i] = ecgShape(clock.msInBeat, clock.periodMs, rAmp)
      pleth[i] = (input.plethAmp ?? 1) * _pressure(clock, PULSE_DELAY_MS.pleth, 150, 0.04)
    }
    const swing = input.thoracicMmHg?.[i] ?? 0
    abp[i] = input.abp
      ? input.abp.dia +
        (input.abp.sys - input.abp.dia) *
          (beating ? _pressure(clock, PULSE_DELAY_MS.abp, 90, 0.1) : 0) +
        swing
      : Number.NaN
    clock.msInBeat += sampleMs
    if (clock.msInBeat >= clock.periodMs) {
      clock.msInBeat -= clock.periodMs
      clock.beat += 1
      clock.prevPeriodMs = clock.periodMs
      clock.periodMs = beating ? beatPeriodMs(input.hrBpm ?? 60, input.seed, clock.beat) : 1000
    }
  }
  return { clock, ecg, abp, pleth }
}
