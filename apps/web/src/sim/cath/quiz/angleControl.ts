/**
 * C アームの角度の操作(PC: マウスのドラッグ・矢印キー / スマホ: ジョイパッド)。
 * 右へ動かすと LAO、上へ動かすと頭側(CRA)。角度の範囲は床置きの装置のおよその可動域
 */
import type { MessageKey } from '@/i18n'
import type { VesselName } from '@/sim/cath/aortaCore'
import type { CarmAngles } from '@/sim/shared/xray/carmCamera'

export const ANGLE_LIMITS = { lao: [-90, 90], cranial: [-45, 45] } as const
/** ドラッグ 1 画素あたりの角度(度) */
export const DRAG_DEG_PER_PX = 0.35
/** ジョイパッドをいっぱいに倒したときの速さ(度/秒) */
export const JOYPAD_MAX_DEG_S = 40

const _clamp = (value: number, [low, high]: readonly [number, number]) =>
  Math.min(high, Math.max(low, value))

export function clampAngles(angles: CarmAngles): CarmAngles {
  return {
    lao: _clamp(angles.lao, ANGLE_LIMITS.lao),
    cranial: _clamp(angles.cranial, ANGLE_LIMITS.cranial)
  }
}

/** ドラッグ(画面の右・下が正の画素) */
export function dragAngles(start: CarmAngles, dx: number, dy: number): CarmAngles {
  return clampAngles({
    lao: start.lao + dx * DRAG_DEG_PER_PX,
    cranial: start.cranial - dy * DRAG_DEG_PER_PX
  })
}

/** 矢印キー(Shift で 5 度ずつ)。角度を変えるキーでなければ null */
export function keyAngles(angles: CarmAngles, key: string, shift: boolean): CarmAngles | null {
  const step = shift ? 5 : 1
  const moves: Record<string, [number, number]> = {
    ArrowRight: [step, 0],
    ArrowLeft: [-step, 0],
    ArrowUp: [0, step],
    ArrowDown: [0, -step]
  }
  const move = moves[key]
  if (!move) return null
  return clampAngles({
    lao: Math.round(angles.lao) + move[0],
    cranial: Math.round(angles.cranial) + move[1]
  })
}

/**
 * ジョイパッドの倒し方(x: 右が正・y: 上が正。どちらも −1〜1)から、dt 秒後の角度。
 * 小さく倒したときに細かく動かせるよう、速さは倒した量の 2 乗にする
 */
export function joypadAngles(angles: CarmAngles, x: number, y: number, dt: number): CarmAngles {
  const speed = (value: number) => Math.sign(value) * value * value * JOYPAD_MAX_DEG_S
  return clampAngles({
    lao: angles.lao + speed(x) * dt,
    cranial: angles.cranial + speed(y) * dt
  })
}

/** 角度を整数に丸めたもの(表示・記録・描画に使う) */
export function roundAngles(angles: CarmAngles): CarmAngles {
  return { lao: Math.round(angles.lao), cranial: Math.round(angles.cranial) }
}

export interface StandardView {
  label: string
  angles: CarmAngles
  /** よく見える所(ボタンの説明) */
  shows: MessageKey
}

/**
 * よく使う角度(ボタン)。造影している冠動脈で替える(2026-12-17 オーナー指示)。
 * 角度は教科書・施設で幅があり、その幅の中で症例の解説(RAO 30 / CAU 25 など)とそろえた。
 * 並びは一般的な撮影の順(2026-12-17 オーナー指示。施設で違う): 左冠動脈は RAO → 尾側(RAO・AP)→ 頭側(RAO・AP・LAO)→
 * スパイダー、右冠動脈は LAO → 頭側 → RAO。出典と幅は docs/research/cath-standard-views.md
 */
export const STANDARD_VIEWS: Record<VesselName, StandardView[]> = {
  lca: [
    { label: 'RAO 30', angles: { lao: -30, cranial: 0 }, shows: '左冠動脈の全体' },
    {
      label: 'RAO 30 / CAU 25',
      angles: { lao: -30, cranial: -25 },
      shows: '左主幹部・回旋枝・鈍縁枝'
    },
    { label: 'AP / CAU 30', angles: { lao: 0, cranial: -30 }, shows: '左主幹部と回旋枝' },
    {
      label: 'RAO 30 / CRA 30',
      angles: { lao: -30, cranial: 30 },
      shows: '前下行枝の中間部から末梢・対角枝'
    },
    { label: 'AP / CRA 35', angles: { lao: 0, cranial: 35 }, shows: '前下行枝の近位部から中間部' },
    {
      label: 'LAO 50 / CRA 30',
      angles: { lao: 50, cranial: 30 },
      shows: '前下行枝と対角枝の分岐(#9・#10)'
    },
    {
      label: 'LAO 45 / CAU 30',
      angles: { lao: 45, cranial: -30 },
      shows: '左主幹部の分岐(#5・#6・#11。スパイダー)'
    }
  ],
  rca: [
    { label: 'LAO 45', angles: { lao: 45, cranial: 0 }, shows: '右冠動脈の全体(#1〜#3)' },
    {
      label: 'LAO 30 / CRA 30',
      angles: { lao: 30, cranial: 30 },
      shows: '右冠動脈の遠位部と #4AV・#4PD の分岐'
    },
    { label: 'AP / CRA 30', angles: { lao: 0, cranial: 30 }, shows: '#4AV・#4PD の分岐(crux)' },
    { label: 'RAO 30', angles: { lao: -30, cranial: 0 }, shows: '右冠動脈の中間部(#2・#3)' }
  ]
}
