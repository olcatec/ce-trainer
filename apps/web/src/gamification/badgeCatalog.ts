/** すべてのバッジ(共通 + 登録したシミュレータ)と、表示の文言 */
import type { Translate } from '@/i18n'
import { COMMON_BADGES } from './badges'
import type { BadgeDef } from './profileTypes'
import { registeredSims, simGamification } from './registry'

/** 共通のバッジの後に、シミュレータの順でそのバッジ */
export function allBadges(): BadgeDef[] {
  return [...COMMON_BADGES, ...registeredSims().flatMap(sim => simGamification(sim)?.badges ?? [])]
}

export const findBadge = (id: string): BadgeDef | undefined =>
  allBadges().find(def => def.id === id)

const _params = (def: BadgeDef, t: Translate) =>
  Object.fromEntries(Object.entries(def.params ?? {}).map(([name, key]) => [name, t(key)]))

export const badgeLabel = (def: BadgeDef, t: Translate) => t(def.label, _params(def, t))
export const badgeHint = (def: BadgeDef, t: Translate) => t(def.hint, _params(def, t))
