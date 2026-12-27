import type { Panel } from '@/sim/cleaning/faces'

/** 横からは支柱の裏面に布が回り込まない。目印と接触判定で同じ視線条件を使う。 */
export function canReachPost(p: Panel, eyeZ: number) {
  return !p.postRadius || (p.face === 'front' ? eyeZ : -eyeZ) >= 0.18
}

/** 縦軸の円柱を手前と奥で別々に展開。横棒や筐体に隠れる部分は範囲から外す。 */
function _pair(
  face: 'front' | 'back',
  offset: number,
  bottom: number,
  top: number,
  centerZ: number,
  radius: number
): Panel[] {
  return [-1, 1].map(side => ({
    face,
    x: side * offset,
    y: (bottom + top) / 2,
    z: face === 'front' ? centerZ : -centerZ,
    width: radius * 2,
    height: top - bottom,
    postRadius: radius,
    depth: 2,
    material: 'grip',
    label: side < 0 ? '取っ手の左支柱とつなぎ目' : '取っ手の右支柱とつなぎ目'
  }))
}

export const POSTS = {
  'patient-monitor': [
    ..._pair('front', 56, 154, 177, -7, 7),
    ..._pair('back', 56, 147, 177, -7, 7)
  ],
  'pulse-oximeter': [..._pair('front', 44, 125, 146, -1, 6), ..._pair('back', 44, 125, 146, -1, 6)],
  // 除細動器は手前のパドルに遮られない背面だけを採用。
  defibrillator: _pair('back', 84, 154, 189, -45, 8)
}
