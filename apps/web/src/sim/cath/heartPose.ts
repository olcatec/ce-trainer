/**
 * 心臓の大きさと傾き(症例ごと)。コアの HeartPose と同じ項目名。
 * 冠動脈の木はコアが同じ姿勢を当てる。大動脈の基部(入口部・カスプ・縦隔)は、姿勢を当てた大動脈の指定から作る
 */
import { pose_aorta } from '@/wasm/sim-cath/sim_cath'
import type { AortaSpec } from './aortaCore'

export interface HeartPose {
  /** 心臓の大きさ(100 が標準の成人) */
  size_pct: number
  /** 正面での傾き(0.1 度。+ で横に寝る・− で立つ) */
  frontal_ddeg: number
  /** 体の軸のまわり(0.1 度。+ で心尖が左外側・背中側へ) */
  axial_ddeg: number
  /** 長軸のまわり(0.1 度。+ で心尖から見て時計回り) */
  roll_ddeg: number
}

export const DEFAULT_POSE: HeartPose = {
  size_pct: 100,
  frontal_ddeg: 0,
  axial_ddeg: 0,
  roll_ddeg: 0
}

export function samePose(a: HeartPose, b: HeartPose): boolean {
  return (
    a.size_pct === b.size_pct &&
    a.frontal_ddeg === b.frontal_ddeg &&
    a.axial_ddeg === b.axial_ddeg &&
    a.roll_ddeg === b.roll_ddeg
  )
}

/** 姿勢を当てた大動脈の指定(基部を動かし、弓の手前までをなめらかにつなぐ。弓から先は同じ) */
export function posedAorta(spec: AortaSpec, pose: HeartPose): AortaSpec {
  return JSON.parse(pose_aorta(JSON.stringify(spec), JSON.stringify(pose))) as AortaSpec
}
