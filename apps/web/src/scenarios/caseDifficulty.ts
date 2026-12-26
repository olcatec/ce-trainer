/**
 * 症例(課題)の難易度を引く。表は sim/{sim}/caseCategories.ts(症例を足したら、そこにも足す。
 * 単体テストが、すべての YAML に難易度があることを確かめる)
 */
import type { Difficulty } from '@/gamification/difficulty'
import { CATH_DIFFICULTY_BY_CASE } from '@/sim/cath/quiz/caseCategories'
import { DIFFICULTY_BY_CASE } from '@/sim/pacemaker/caseCategories'
import { VENT_DIFFICULTY_BY_CASE } from '@/sim/ventilator/caseCategories'
import type { SimulatorId } from '@/simulators'
import { CLEANING_LEVELS } from '@/sim/cleaning/devices'

const _TABLES: Record<SimulatorId, Readonly<Record<string, Difficulty>>> = {
  pacemaker: DIFFICULTY_BY_CASE,
  cath: CATH_DIFFICULTY_BY_CASE,
  cleaning: CLEANING_LEVELS,
  ventilator: VENT_DIFFICULTY_BY_CASE
}

/** 表に無い症例は初級(倍率 ×1。点を多く出しすぎない側) */
export function difficultyOf(sim: SimulatorId, caseId: string): Difficulty {
  return _TABLES[sim]?.[caseId] ?? 1
}

export const difficultyTable = (sim: SimulatorId) => _TABLES[sim] ?? {}
