/**
 * シミュレータごとのポイント・星の登録表。新しいシミュレータは、ここに 1 行足す
 * (Firestore のルールの `sim` の列挙にも足す。docs/specs/gamification.md「シミュレータを足す」)
 */
import { cathGamification } from '@/sim/cath/quiz/gamification'
import { pacemakerGamification } from '@/sim/pacemaker/gamification'
import { ventilatorGamification } from '@/sim/ventilator/gamification'
import { CLEANING_OPEN, VENTILATOR_OPEN } from '@/simulators'
import { cleaningGamification } from '@/sim/cleaning/gamification'
import type { SimGamification, SimId } from './types'

const _REGISTRY: Partial<Record<SimId, SimGamification<never>>> = {
  pacemaker: pacemakerGamification,
  cath: cathGamification,
  // 監修の前は本番の記録のページに出さない(src/simulators.ts の VENTILATOR_OPEN)
  ...(VENTILATOR_OPEN ? { ventilator: ventilatorGamification } : {}),
  ...(CLEANING_OPEN ? { cleaning: cleaningGamification } : {})
}

/** 登録したシミュレータの一覧(記録のページ・共通のバッジが使う) */
export function registeredSims(): SimId[] {
  return Object.keys(_REGISTRY) as SimId[]
}

export function simGamification(sim: SimId): SimGamification<never> | null {
  return _REGISTRY[sim] ?? null
}
