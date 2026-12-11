/**
 * バッジの判定の枠と、共通のバッジ(`common:`)。シミュレータのバッジは各 `sim/{sim}/` に置く。
 * 条件は純粋な関数。取った日はプロフィール(users/{uid} の badges)に残す
 */
import { mdiChevronTripleUp, mdiFire, mdiFlagCheckered, mdiPuzzleOutline } from '@mdi/js'
import type { BadgeContext, BadgeDef } from './profileTypes'

const _streak = (days: number, label: BadgeDef['label'], hint: BadgeDef['hint']): BadgeDef => ({
  id: `common:streak_${days}`,
  label,
  hint,
  icon: mdiFire,
  earned: context => context.user.streak.count >= days
})

const _level = (level: number, label: BadgeDef['label'], hint: BadgeDef['hint']): BadgeDef => ({
  id: `common:level_${level}`,
  label,
  hint,
  icon: mdiChevronTripleUp,
  earned: context => context.level >= level
})

export const COMMON_BADGES: readonly BadgeDef[] = [
  {
    id: 'common:first_play',
    label: 'はじめの一歩',
    hint: '練習を 1 回終える',
    icon: mdiFlagCheckered,
    earned: () => true
  },
  _streak(3, '3 日連続', '3 日続けて練習する'),
  _streak(7, '7 日連続', '7 日続けて練習する'),
  _streak(30, '30 日連続', '30 日続けて練習する'),
  _level(5, 'Lv 5', 'Lv 5 になる'),
  _level(10, 'Lv 10', 'Lv 10 になる'),
  _level(20, 'Lv 20', 'Lv 20 になる'),
  {
    id: 'common:two_sims',
    label: '2 つのシミュレータ',
    hint: '2 つのシミュレータで練習する',
    icon: mdiPuzzleOutline,
    earned: context => Object.keys(context.user.sims).length >= 2
  }
]

/** この回で新しく取ったバッジの ID(取った順ではなく、一覧の順) */
export function newlyEarned(
  defs: readonly BadgeDef[],
  context: BadgeContext,
  owned: Readonly<Record<string, string>>
): string[] {
  return defs.filter(def => !(def.id in owned) && def.earned(context)).map(def => def.id)
}
