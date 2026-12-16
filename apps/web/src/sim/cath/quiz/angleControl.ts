/**
 * C アームの角度の操作(PC: マウスのドラッグ・矢印キー / スマホ: ジョイパッド)。
 * 右へ動かすと LAO、上へ動かすと頭側(CRA)。角度の範囲は床置きの装置のおよその可動域
 */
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

/** よく使う角度(ボタン) */
export const STANDARD_VIEWS: { label: string; angles: CarmAngles }[] = [
  { label: 'RAO 30 / CAU 25', angles: { lao: -30, cranial: -25 } },
  { label: 'RAO 30 / CRA 30', angles: { lao: -30, cranial: 30 } },
  { label: 'AP / CRA 35', angles: { lao: 0, cranial: 35 } },
  { label: 'LAO 50 / CRA 30', angles: { lao: 50, cranial: 30 } },
  { label: 'LAO 45 / CAU 30', angles: { lao: 45, cranial: -30 } },
  { label: 'LAO 45', angles: { lao: 45, cranial: 0 } },
  { label: 'RAO 30', angles: { lao: -30, cranial: 0 } },
  { label: 'AP / CAU 30', angles: { lao: 0, cranial: -30 } }
]
