/** 心カテの胸郭。安静呼吸の胸壁マーカーの変位を骨の動きの目安にする。
 * Takashima ほか (2017) 表 3 の背臥位。方向と領域の補間は docs/research/cath-respiration.md。
 */
import { MathUtils } from 'three'
import type { BoneAsset } from '@/sim/shared/xray/boneLayer'

/** コアの安静呼吸で横隔膜が最も下がる距離。 */
const _QUIET_MM = 15

function _motion(bone: BoneAsset, midlineX: number, ribs: boolean) {
  if (!bone.inner) throw new Error('骨の内面がありません')
  const outer = bone.outer.getAttribute('position')
  const inner = bone.inner.getAttribute('position')
  const outside = new Float32Array(outer.array)
  const inside = new Float32Array(inner.array)
  const delta = new Float32Array(outside.length)
  for (let i = 0; i < outside.length; i += 3) {
    const x = outside[i]! - midlineX
    const y = outside[i + 1]!
    const z = outside[i + 2]!
    // +Y は背中側。背骨に近いほど静止させ、胸骨の素材は肩に向かって動きを止める。
    const medial = ribs ? 1 : 1 - MathUtils.smoothstep(Math.abs(x), 35, 65)
    const front = (1 - MathUtils.smoothstep(y, -30, 55)) * medial
    const side = ribs
      ? MathUtils.smoothstep(Math.abs(x), 60, 135) * (1 - MathUtils.smoothstep(y, 0, 55))
      : 0
    const lower = MathUtils.smoothstep(-z, 35, 105)
    delta[i] = Math.sign(x) * 0.41 * side
    delta[i + 1] = -(0.69 + 0.81 * lower) * Math.max(front, side)
    delta[i + 2] = (1.14 + 0.55 * lower) * front
  }
  return (phase: number) => {
    // 同じ頂点番号の外面と内面を一緒に動かし、呼吸で皮質の厚さを変えない。
    for (let i = 0; i < delta.length; i++) {
      const shift = phase * delta[i]!
      outer.array[i] = outside[i]! + shift
      inner.array[i] = inside[i]! + shift
    }
    outer.needsUpdate = true
    inner.needsUpdate = true
  }
}

export function ribMotion(ribs: BoneAsset, shoulder: BoneAsset, midlineX: number) {
  const moveRibs = _motion(ribs, midlineX, true)
  const moveSternum = _motion(shoulder, midlineX, false)
  let previous = 0
  return (diaphragmMm: number) => {
    // 息止めで横隔膜だけが頭側に漂うときは骨を動かさない。
    const phase = MathUtils.clamp(diaphragmMm / _QUIET_MM, 0, 1)
    if (phase === previous) return
    previous = phase
    moveRibs(phase)
    moveSternum(phase)
  }
}
