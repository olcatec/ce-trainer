/**
 * ベッドと患者の人形(フェルトの人形に近い、つやの少ない簡略な形。臨床工学技士.com の病院ジオラマの人形に寄せる)。
 * 背もたれは 25° ほど起こす(人工呼吸中の頭側挙上)。胸・お腹・首と肩は呼吸の動き(motion.ts)で、
 * 顔色・汗・表情・不穏の動きは患者の様子(look.ts)で変える。顔は faceModel.ts
 */
import { Group, Vector3, type Mesh, type MeshStandardMaterial, type Object3D } from 'three'
import { FaceModel } from './faceModel'
import type { Kit, Vec3 } from './kit'
import type { PatientLook } from './look'
import type { BreathPose } from './motion'

const _SKIN = 0xf1c6a5
const _SKIN_CYANOSIS = [0xf1c6a5, 0xd9c2c4, 0xc3bccf] as const
const _GOWN = { color: 0xa9cbe3 }
const _BACKREST_RAD = 0.44
/** 背もたれの回る軸(マットレスの上・腰の位置) */
const _HIP: Vec3 = [0, 0.62, 0.08]
const _HEAD: Vec3 = [0, 0.13, -0.74]

export class DollModel {
  readonly head = new Group()
  private readonly _backrest = new Group()
  private readonly _chest: Mesh
  private readonly _abdomen: Mesh
  private readonly _shoulders: Mesh[] = []
  private readonly _neckMuscles: Mesh[] = []
  private readonly _arms: Group[] = []
  private readonly _skin: MeshStandardMaterial
  private readonly _face: FaceModel

  constructor(kit: Kit, parent: Object3D) {
    this._bed(kit, parent)
    this._skin = kit.ownMaterial({ color: _SKIN, roughness: 0.95 })
    const lips = kit.ownMaterial({ color: 0xc9706a, roughness: 0.8 })
    const skin = this._skin
    const b = this._backrest
    b.position.set(..._HIP)
    b.rotation.x = _BACKREST_RAD
    parent.add(b)
    kit.box([0.88, 0.12, 0.95], [0, -0.06, -0.47], { color: 0xf4f6f8 }, b) // 背もたれのマットレス
    kit.box([0.42, 0.07, 0.28], [0, 0.0, -0.76], { color: 0xffffff }, b) // 枕
    // 胴体(平たいカプセル)の上に、呼吸で動く胸とお腹のふくらみ
    kit.capsule(0.16, [0, 0.06, -0.47], [0, 0.06, -0.08], _GOWN, b).scale.set(1, 1, 0.5)
    this._abdomen = kit.sphere(1, [0, 0.1, -0.14], _GOWN, b, [0.13, 0.05, 0.12])
    this._chest = kit.sphere(1, [0, 0.11, -0.37], _GOWN, b, [0.15, 0.05, 0.13])
    for (const side of [-1, 1]) {
      this._shoulders.push(kit.sphere(0.055, [side * 0.18, 0.07, -0.5], _GOWN, b))
      this._neckMuscles.push(
        kit.capsule(0.012, [side * 0.042, 0.115, -0.66], [side * 0.02, 0.1, -0.545], skin, b)
      )
      const arm = new Group()
      arm.position.set(side * 0.21, 0.06, -0.48)
      b.add(arm)
      kit.capsule(0.04, [0, 0, 0], [side * 0.03, -0.01, 0.23], _GOWN, arm)
      kit.capsule(0.033, [side * 0.03, -0.01, 0.23], [side * -0.01, 0.0, 0.44], skin, arm)
      kit.sphere(0.04, [side * -0.015, 0.0, 0.48], skin, arm, [1, 0.6, 1.3])
      for (const dx of [-0.018, 0, 0.018])
        kit.sphere(0.011, [side * -0.015 + dx, 0.004, 0.53], lips, arm) // 指先
      this._arms.push(arm)
    }
    kit.capsule(0.046, [0, 0.07, -0.53], [0, 0.1, -0.65], skin, b) // 首
    this.head.position.set(..._HEAD)
    b.add(this.head)
    kit.sphere(0.105, [0, 0, 0], skin, this.head)
    kit.sphere(0.108, [0, -0.012, -0.02], { color: 0x4a3426 }, this.head, [1, 0.85, 1]) // 髪(後ろと上)
    kit.sphere(0.024, [0.104, 0, -0.005], skin, this.head, [0.5, 1, 1]) // 耳
    kit.sphere(0.024, [-0.104, 0, -0.005], skin, this.head, [0.5, 1, 1])
    this._face = new FaceModel(kit, this.head, lips)
    // 脚と掛け物(背もたれの外)
    for (const side of [-1, 1])
      kit.capsule(
        0.055,
        [side * 0.09, 0.69, 0.12],
        [side * 0.1, 0.69, 0.86],
        { color: 0xd6dde6 },
        parent
      )
    kit.box([0.66, 0.1, 0.92], [0, 0.71, 0.5], { color: 0xe3eaf2 }, parent)
  }

  private _bed(kit: Kit, parent: Object3D): void {
    const metal = { color: 0xb8bec6, roughness: 0.5 }
    kit.box([0.96, 0.08, 2.06], [0, 0.42, 0], { color: 0x9aa4b0, roughness: 0.6 }, parent)
    kit.box([0.88, 0.12, 1.0], [0, 0.56, 0.52], { color: 0xf4f6f8 }, parent)
    for (const x of [-0.42, 0.42])
      for (const z of [-0.95, 0.95]) kit.cylinder(0.025, 0.38, [x, 0.19, z], metal, parent)
    kit.box([0.96, 0.42, 0.04], [0, 0.66, 1.04], { color: 0xc9b79c }, parent) // 足側の板
    kit.box([0.96, 0.5, 0.04], [0, 0.7, -1.04], { color: 0xc9b79c }, parent) // 頭側の板
    kit.box([0.03, 0.05, 0.9], [-0.47, 0.8, -0.2], metal, parent) // 奥の柵
    for (const z of [-0.6, 0.2]) kit.cylinder(0.012, 0.36, [-0.47, 0.62, z], metal, parent)
  }

  /** 頭の中の点を、場面の座標に直す(回路の端をつなぐ位置) */
  toWorld(local: Vec3): Vec3 {
    this.head.updateWorldMatrix(true, false)
    const p = this.head.localToWorld(new Vector3(...local))
    return [p.x, p.y, p.z]
  }

  update(pose: BreathPose, look: PatientLook | null, timeS: number): void {
    this._chest.scale.y = 0.05 * (1 + 0.45 * pose.chest)
    this._abdomen.scale.y = 0.05 * (1 + 0.6 * pose.abdomen)
    const accessory = look?.accessory === true
    const lift = pose.neck * (accessory ? 0.025 : 0.004)
    for (const shoulder of this._shoulders) shoulder.position.z = -0.5 - lift
    for (const muscle of this._neckMuscles) {
      const bulge = accessory ? 1.6 + 0.8 * pose.neck : 1
      muscle.scale.set(bulge, 1, bulge)
    }
    if (!look) return
    const agitation = look.agitation
    // 不穏: 頭を左右に振り、手を動かす。気管チューブの症例は回路が外れて見えないよう小さくする
    const sway = look.interface === 'tube' ? 0.05 : 0.12
    this.head.rotation.z = Math.sin(timeS * 2.3) * sway * agitation
    this.head.rotation.x = look.consciousness === 'deep' ? 0.08 : 0
    this._arms.forEach((arm, i) => {
      arm.rotation.x =
        agitation > 0 ? (0.12 + 0.1 * Math.sin(timeS * 3.1 + i * 1.7)) * agitation : 0
    })
    this._skin.color.setHex(_SKIN_CYANOSIS[look.cyanosis] ?? _SKIN)
    this._face.update(look, this._skin, timeS)
  }
}
