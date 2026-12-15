/**
 * ベッドと患者の人形(フェルトの人形に近い、つやの少ない簡略な形。臨床工学技士.com の病院ジオラマの人形に寄せる)。
 * 背もたれは 25° ほど起こす(人工呼吸中の頭側挙上)。胸・お腹・首と肩は呼吸の動き(motion.ts)で、
 * 顔色・汗・表情・不穏の動きは患者の様子(look.ts)で変える。顔は faceModel.ts
 */
import { Group, Vector3, Mesh, MeshStandardMaterial, type Object3D } from 'three'
import { buildBed } from '@/sim/ventilator/bedside/hospitalBed'
import { buildBedding, buildLeads, sleeve } from '@/sim/ventilator/bedside/patientDetails'
import { buildGown } from '@/sim/ventilator/bedside/gownModel'
import { FaceModel } from '@/sim/ventilator/bedside/faceModel'
import type { Kit, Vec3 } from '@/sim/ventilator/bedside/kit'
import type { PatientLook } from '@/sim/ventilator/bedside/look'
import type { BreathPose } from '@/sim/ventilator/bedside/motion'

const _SKIN = 0xf1c6a5
const _SKIN_CYANOSIS = [0xf1c6a5, 0xd9c2c4, 0xc3bccf] as const
const _GOWN = { color: 0x72aac0, roughness: 0.96 }
const _BACKREST_RAD = 0.44
/** 背もたれの回る軸(マットレスの上・腰の位置) */
const _HIP: Vec3 = [0, 0.62, 0.08]
const _HEAD: Vec3 = [0, 0.137, -0.711]

export class DollModel {
  readonly head = new Group()
  readonly bed = new Group()
  private readonly _backrest = new Group()
  private readonly _gown: Mesh[]
  private readonly _neckMuscles: Mesh[] = []
  private readonly _arms: Group[] = []
  private readonly _skin: MeshStandardMaterial
  private readonly _face: FaceModel

  constructor(kit: Kit, parent: Object3D) {
    parent.add(this.bed)
    buildBed(kit, this.bed)
    this._skin = kit.ownMaterial({ color: _SKIN, roughness: 0.95 })
    const lips = kit.ownMaterial({ color: 0xc9706a, roughness: 0.8 })
    const skin = this._skin
    const b = this._backrest
    b.position.set(..._HIP)
    b.rotation.x = _BACKREST_RAD
    parent.add(b)
    buildBedding(kit, b)
    buildLeads(kit, b)
    this._gown = buildGown(kit, b, _GOWN)
    for (const side of [-1, 1]) {
      this._neckMuscles.push(
        kit.capsule(0.012, [side * 0.042, 0.115, -0.66], [side * 0.02, 0.1, -0.545], skin, b)
      )
      const arm = new Group()
      arm.position.set(side * 0.143, 0.062, -0.482)
      b.add(arm)
      kit.capsule(0.047, [0, 0.007, 0], [side * 0.069, -0.008, 0.205], _GOWN, arm)
      kit.capsule(0.033, [side * 0.069, -0.008, 0.23], [side * 0.055, 0.0, 0.44], skin, arm)
      kit.sphere(0.034, [side * 0.052, 0.0, 0.48], skin, arm, [1, 0.62, 1.25])
      for (const dx of [-0.018, 0, 0.018]) {
        kit.sphere(0.009, [side * 0.052 + dx, 0.003, 0.511], skin, arm, [0.85, 0.75, 1.55])
      }
      sleeve(kit, arm, side)
      this._arms.push(arm)
    }
    kit.capsule(0.046, [0, 0.07, -0.53], [0, 0.1, -0.65], skin, b) // 首
    this.head.position.set(..._HEAD)
    b.add(this.head)
    kit.sphere(0.105, [0, 0, 0], skin, this.head)
    kit.sphere(0.024, [0.104, 0, -0.005], skin, this.head, [0.5, 1, 1]) // 耳
    kit.sphere(0.024, [-0.104, 0, -0.005], skin, this.head, [0.5, 1, 1])
    this._face = new FaceModel(kit, this.head, lips)
    b.traverse(child => {
      if (
        child instanceof Mesh &&
        child.material instanceof MeshStandardMaterial &&
        !child.material.transparent
      ) {
        child.receiveShadow = true
        child.castShadow = true
      }
    })
  }

  /** 頭の中の点を、場面の座標に直す(回路の端をつなぐ位置) */
  toWorld(local: Vec3): Vec3 {
    this.head.updateWorldMatrix(true, false)
    const p = this.head.localToWorld(new Vector3(...local))
    return [p.x, p.y, p.z]
  }

  update(pose: BreathPose, look: PatientLook | null, timeS: number): void {
    for (const part of this._gown) {
      const morph = part.morphTargetInfluences
      if (!morph) continue
      morph[0] = pose.chest
      morph[1] = pose.abdomen
    }
    const accessory = look?.accessory === true
    const lift = pose.neck * (accessory ? 0.025 : 0.004)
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
      arm.position.z = -0.482 - lift
      arm.rotation.x =
        agitation > 0 ? -(0.12 + 0.1 * Math.sin(timeS * 3.1 + i * 1.7)) * agitation : 0
    })
    this._skin.color.setHex(_SKIN_CYANOSIS[look.cyanosis] ?? _SKIN)
    this._face.update(look, this._skin, timeS)
  }
}
