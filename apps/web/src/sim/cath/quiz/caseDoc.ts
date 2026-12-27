/**
 * 心カテマスターの症例(scenarios/cath/*.yaml をビルドした JSON)。形はスキーマ(scenarios/schema/cath.schema.json)で
 * ビルドのときに確かめてあるので、ここでは型を当てて、場面(冠動脈の木・心拍)の指定に直すだけ
 */
import type { Rhythm } from '../core'
import type { TreeSpec } from '../coronaryCore'
import type { HeartPose } from '../heartPose'
import type { LesionSpec } from '../lesionSpec'
import type { AortaSpec, VesselName } from '../aortaCore'
import { TEST_AORTA } from '../spike/testAorta'
import { EMPTY_WALL, type WallSpec } from '../wallSpec'
import type { CarmAngles } from '@/sim/shared/xray/carmCamera'

export const SEVERITIES = [25, 50, 75, 90, 99, 100] as const
export type Severity = (typeof SEVERITIES)[number]

export interface CathView extends CarmAngles {
  vessel: VesselName
}

/** 大動脈の、入口部の高さ(弁輪から mm)・右の入口部の向き・左右の開き(度) */
export type OstiaSpec = Pick<
  AortaSpec,
  | 'left_ostium_height_mm'
  | 'right_ostium_height_mm'
  | 'right_ostium_angle_deg'
  | 'ostia_separation_deg'
>

export interface CathCaseDoc {
  id: string
  version: number
  sim: 'cath'
  tier: 1 | 2 | 3
  /** 造影の動きの値(画面には出さない)。年齢・性別・経過などの背景は持たない(2026-12-13 オーナー指示) */
  patient: {
    heart_rate_bpm: number
    breath: 'hold' | 'quiet'
  }
  anatomy: Omit<TreeSpec, 'lesions' | 'wall' | 'heart'> & { heart: HeartPose }
  lesions: LesionSpec[]
  /** 入口部の高さ・向き・開き(症例の走行のパターンで変える。省くと標準の大動脈) */
  aorta?: Partial<OstiaSpec>
  wall?: WallSpec
  start: CathView
  /** 対象病変なしは null。複数病変では先頭の病変の許容回答。 */
  quiz: null | {
    segment: string
    accept: string[]
    severity: Severity
    severity_accept: Severity[]
  }
  debrief: {
    diagnosis: string
    explanation: string
    views: (CathView & { note?: string })[]
    references?: { title: string; url: string }[]
  }
}

export function parseCathCase(json: string): CathCaseDoc {
  const doc = JSON.parse(json) as CathCaseDoc
  if (doc.sim !== 'cath' || !Array.isArray(doc.lesions))
    throw new Error('心カテの症例ではありません')
  if (doc.lesions.length === 0 && doc.quiz === null) return doc
  if (!doc.quiz || doc.lesions[0]?.segment !== doc.quiz.segment || !doc.quiz.segment)
    throw new Error(`${doc.id}: 責任病変と正解が一致しません`)
  const segments = new Set(doc.lesions.map(lesion => lesion.segment))
  if (
    segments.size !== doc.lesions.length ||
    doc.lesions.some(l => !SEVERITIES.some(s => s === l.severity_pct))
  )
    throw new Error(`${doc.id}: 区域の重複または狭窄度の誤り`)
  return doc
}

/** 責任病変(quiz.segment の区域にある病変) */
export function responsibleLesion(doc: CathCaseDoc): LesionSpec | undefined {
  return doc.lesions.find(lesion => lesion.segment === doc.quiz?.segment)
}

/** 冠動脈の木の指定(コアに渡す) */
export function caseTree(doc: CathCaseDoc): TreeSpec {
  return {
    ...doc.anatomy,
    lesions: doc.lesions,
    ...(doc.wall ? { wall: { ...EMPTY_WALL, ...doc.wall } } : {})
  }
}

/** 心拍と呼吸(RR のゆらぎは既定の ±15 ms。種は症例の種) */
export function caseRhythm(doc: CathCaseDoc): Rhythm {
  return {
    heartRateBpm: doc.patient.heart_rate_bpm,
    rrJitterMs: 15,
    breath: doc.patient.breath,
    seed: doc.anatomy.seed
  }
}

/** 症例の大動脈(姿勢を当てる前。入口部は症例のパターンの値) */
export function caseAorta(doc: CathCaseDoc): AortaSpec {
  return { ...TEST_AORTA, ...doc.aorta }
}
