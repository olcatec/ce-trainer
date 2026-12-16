/**
 * 難易度ごとのテーマの色とアイコン(2026-12-16 オーナー指示: 級ごとに色を決め、札・ボタン・演出をその色でそろえる)。
 * 初級は緑・中級は黄・上級は赤。アイコンは段の数で級を表す棒(範囲のボタンでは「その級まで」の意味にもなる)。
 * Tailwind がクラスを拾えるよう、クラスは組み立てずに文字列のまま書く
 */
import { mdiSignalCellular1, mdiSignalCellular2, mdiSignalCellular3 } from '@mdi/js'
import type { Difficulty } from '@/gamification/difficulty'

export interface DifficultyTheme {
  /** 明るい地の札 */
  badge: string
  /** 暗い帯の上の札 */
  badgeDark: string
  /** 選んでいない範囲のボタン */
  idle: string
  /** 選んだ範囲のボタン(塗りつぶし) */
  selected: string
  /** 結果の点の欄の上の帯 */
  accent: string
}

export const DIFFICULTY_ICON: Record<Difficulty, string> = {
  1: mdiSignalCellular1,
  2: mdiSignalCellular2,
  3: mdiSignalCellular3
}

export const DIFFICULTY_THEME: Record<Difficulty, DifficultyTheme> = {
  1: {
    badge: 'bg-emerald-50 text-emerald-800 ring-emerald-300',
    badgeDark: 'bg-emerald-500/25 text-emerald-100 ring-emerald-400/60',
    idle: 'border-emerald-200 bg-white text-emerald-800 hover:border-emerald-500 hover:bg-emerald-50',
    selected: 'border-emerald-600 bg-emerald-600 text-white shadow-md shadow-emerald-600/30',
    accent: 'border-t-emerald-500'
  },
  2: {
    badge: 'bg-amber-50 text-amber-800 ring-amber-300',
    badgeDark: 'bg-amber-500/25 text-amber-100 ring-amber-400/60',
    idle: 'border-amber-200 bg-white text-amber-800 hover:border-amber-500 hover:bg-amber-50',
    selected: 'border-amber-500 bg-amber-500 text-white shadow-md shadow-amber-500/30',
    accent: 'border-t-amber-400'
  },
  3: {
    badge: 'bg-rose-50 text-rose-800 ring-rose-300',
    badgeDark: 'bg-rose-500/25 text-rose-100 ring-rose-400/60',
    idle: 'border-rose-200 bg-white text-rose-800 hover:border-rose-500 hover:bg-rose-50',
    selected: 'border-rose-600 bg-rose-600 text-white shadow-md shadow-rose-600/30',
    accent: 'border-t-rose-500'
  }
}
