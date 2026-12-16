/**
 * 患者の人形の呼吸の動き。コアの波形(10 ms ごとの 7 チャンネル)から、画面が毎フレーム作る(表示だけ)。
 * - 胸の上がり: チャンネル 2(換気量。吸気の始まりからの正味の量)
 * - お腹と首: チャンネル 5(吸気努力 Pmus)。努力でお腹がふくらみ、強い努力で送気が少なければ胸がへこむ(シーソー)
 * 左右差は出さない(docs/specs/ventilator-screen.md「患者の様子の描き方」)。
 * 大きさは控えめにする(呼吸回数・換気量は数値で読む練習を残す)
 */

export const VOLUME_CHANNEL = 2
export const PMUS_CHANNEL = 5

/** 人形の動きの量(どれも 0 前後〜1 程度。描く側が長さに直す) */
export interface BreathPose {
  /** 胸の上がり(負は、へこみ) */
  chest: number
  /** お腹のふくらみ */
  abdomen: number
  /** 首と肩の吸気の動き(呼吸補助筋。描く側は accessory のときだけ大きく出す) */
  neck: number
}

export const REST_POSE: BreathPose = { chest: 0, abdomen: 0, neck: 0 }

/** これだけ入ると胸の上がりを 1 とする量(mL)【独自】 */
const _FULL_VOLUME_ML = 600
/** これだけの努力でお腹・首を 1 とする(cmH2O)【独自】 */
const _FULL_PMUS = 15
/** 送気がこれより少ないと、努力で胸がへこみ始める(mL)【独自】 */
const _SEESAW_VOLUME_ML = 250

function _clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value))
}

/** 1 点の換気量と吸気努力から、人形の動きを決める(純粋な関数) */
export function poseFrom(volumeMl: number, pmusCmh2o: number): BreathPose {
  const v = _clamp(volumeMl / _FULL_VOLUME_ML, -0.2, 1.5)
  const p = _clamp(pmusCmh2o / _FULL_PMUS, 0, 1.5)
  const short = Math.max(0, 1 - Math.max(0, volumeMl) / _SEESAW_VOLUME_ML)
  return {
    chest: 0.7 * v - 0.4 * p * short,
    abdomen: 0.35 * v + 0.65 * p,
    neck: p
  }
}

/** 届いた波形のうち最後の点の動き。点が無ければ null */
export function latestPose(samples: Float32Array, channels: number): BreathPose | null {
  if (channels <= PMUS_CHANNEL || samples.length < channels) return null
  const last = Math.floor(samples.length / channels) - 1
  const base = last * channels
  return poseFrom(samples[base + VOLUME_CHANNEL] ?? 0, samples[base + PMUS_CHANNEL] ?? 0)
}

/** 描くフレームごとに、目標の動きへなめらかに寄せる(alpha は 1 フレームで寄せる割合) */
export function easePose(current: BreathPose, target: BreathPose, alpha: number): BreathPose {
  const a = _clamp(alpha, 0, 1)
  return {
    chest: current.chest + (target.chest - current.chest) * a,
    abdomen: current.abdomen + (target.abdomen - current.abdomen) * a,
    neck: current.neck + (target.neck - current.neck) * a
  }
}
