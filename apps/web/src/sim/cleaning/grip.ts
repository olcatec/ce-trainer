import type { Panel } from '@/sim/cleaning/faces'

/** X軸方向の円筒を、上部と、手前・奥から見える下部の3枚に展開する。 */
export function grip(
  y: number,
  z: number,
  width: number,
  radius: number,
  height: number,
  innerWidth = width
): Panel[] {
  const half = height / (2 * radius)
  const base: Panel = {
    face: 'top',
    x: 0,
    y,
    z,
    width,
    height,
    radius,
    depth: 2,
    material: 'grip',
    label: '取っ手のグリップ'
  }
  const lower = (side: 1 | -1): Panel => ({
    ...base,
    width: innerWidth,
    height: (Math.PI - half) * radius,
    angle: (side * (Math.PI + half)) / 2,
    underside: side === 1 ? 'front' : 'back',
    label: side === 1 ? '取っ手の裏（手前側）' : '取っ手の裏（奥側）'
  })
  return [base, lower(1), lower(-1)]
}

/** 機器から視点への単位方向。筐体の下や支柱越しからは裏側に触れない。 */
export function canReachGrip(eyeY: number, eyeZ: number) {
  return Math.abs(eyeZ) >= 0.45 && eyeY >= -0.12 * Math.abs(eyeZ)
}

/** 真下から見ると筐体が手前に来る。隙間から見える範囲で布の縁を届かせる。 */
export function gripAim(panel: Panel, y: number) {
  if (!panel.underside || !panel.radius) return y
  const angle = (panel.angle ?? 0) - (y - panel.y) / panel.radius
  const aim = Math.sign(angle) * Math.min(2.18, Math.max(1.98, Math.abs(angle)))
  return panel.y + ((panel.angle ?? 0) - aim) * panel.radius
}
