/**
 * 人形の顔(目・眉・口・唇・頬・汗の粒)。顔の変化は大きめに描く(docs/specs/ventilator-screen.md「患者の様子の描き方」)。
 * 頭の向きの決まり(頭の中の座標): 顔の前が +y、頭のてっぺんが −z、患者の右が +x
 * - 目: 意識が深い = 閉じる・浅い = 半分・覚醒 = 開く。不穏は見開く
 * - 眉: 努力と不穏で内側が上がる(苦しい顔)
 * - 口: 努力で開く。唇の色はチアノーゼで青くなる
 * - 汗: 額の粒の数(発汗 1 で 3 粒・2 で 7 粒)と、肌のつや
 */
import type { Mesh, MeshStandardMaterial, Object3D } from 'three'
import { Group } from 'three'
import type { Kit } from './kit'
import type { PatientLook } from './look'

const _LIPS = [0xc9706a, 0x8f7cb8, 0x5d62b5] as const
const _EYE_OPEN = { deep: 0.08, light: 0.45, awake: 1 } as const

const _SWEAT: Array<[number, number]> = [
  [-0.035, -0.07],
  [0.03, -0.075],
  [0.0, -0.082],
  [-0.055, -0.045],
  [0.058, -0.05],
  [-0.015, -0.064],
  [0.017, -0.088]
]

export class FaceModel {
  private readonly _eyes: Group[] = []
  private readonly _lids: Mesh[] = []
  private readonly _brows: Mesh[] = []
  private readonly _mouth: Mesh
  private readonly _sweat: Mesh[] = []
  private readonly _cheeks: Mesh[] = []

  constructor(
    kit: Kit,
    head: Object3D,
    private readonly _lips: MeshStandardMaterial
  ) {
    const dark = { color: 0x2b2420 }
    for (const side of [-1, 1]) {
      const eye = new Group()
      eye.position.set(side * 0.038, 0.088, -0.028)
      head.add(eye)
      kit.sphere(0.017, [0, 0, 0], { color: 0xfbfaf7 }, eye, [1, 0.45, 0.75])
      kit.sphere(0.009, [0, 0.006, 0], dark, eye, [1, 0.5, 1])
      this._eyes.push(eye)
      // 閉じた目の線
      this._lids.push(kit.box([0.032, 0.004, 0.004], [side * 0.038, 0.097, -0.028], dark, head))
      const brow = kit.box(
        [0.036, 0.007, 0.008],
        [side * 0.04, 0.081, -0.058],
        { color: 0x4a3426 },
        head
      )
      this._brows.push(brow)
      const cheek = kit.sphere(
        0.018,
        [side * 0.062, 0.075, 0.012],
        { color: 0xf0a59a },
        head,
        [1, 0.3, 0.8]
      )
      this._cheeks.push(cheek)
    }
    kit.sphere(0.016, [0, 0.106, -0.004], { color: 0xe9b48f }, head, [0.8, 0.7, 1]) // 鼻
    this._mouth = kit.sphere(0.02, [0, 0.088, 0.046], { color: 0x5a2328 }, head, [1.1, 0.3, 0.5])
    kit.torus(0.021, 0.0045, [0, 0.09, 0.046], _lips, head).rotation.set(Math.PI / 2, 0, 0)
    for (const [x, z] of _SWEAT) {
      const drop = kit.sphere(
        0.0065,
        [x, Math.sqrt(0.105 ** 2 - x * x - z * z) + 0.002, z],
        { color: 0xe8f6ff, roughness: 0.1, opacity: 0.85 },
        head,
        [1, 0.8, 1.3]
      )
      this._sweat.push(drop)
    }
  }

  update(look: PatientLook, skin: MeshStandardMaterial, timeS: number): void {
    const distress = Math.min(1, (look.effort + look.agitation) / 3)
    const open =
      look.agitation > 0 && look.consciousness === 'awake' ? 1.25 : _EYE_OPEN[look.consciousness]
    // まばたき(覚醒しているときだけ。見た目だけ)
    const blink = look.consciousness === 'awake' && timeS % 4.3 < 0.12 ? 0.1 : 1
    for (const eye of this._eyes) eye.scale.set(1, 1, Math.max(0.05, open * blink))
    for (const lid of this._lids) lid.visible = open * blink < 0.2
    this._brows.forEach((brow, i) => {
      const side = i === 0 ? -1 : 1
      brow.rotation.y = side * -0.45 * distress
      brow.position.z = -0.058 - 0.006 * distress
      brow.position.y = 0.081 - 0.004 * distress
    })
    this._mouth.scale.set(1.1, 0.3, 0.4 + 0.35 * look.effort)
    this._lips.color.setHex(_LIPS[look.cyanosis] ?? _LIPS[0])
    for (const cheek of this._cheeks) cheek.visible = look.cyanosis === 0
    const drops = look.sweating === 0 ? 0 : look.sweating === 1 ? 3 : 7
    this._sweat.forEach((drop, i) => (drop.visible = i < drops))
    skin.roughness = look.sweating === 2 ? 0.45 : look.sweating === 1 ? 0.7 : 0.95
  }
}
