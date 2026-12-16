/**
 * 頭に付くもの(頭の座標で作り、頭と一緒に動く)。
 * - 気管チューブ: 口から出て患者の右(呼吸器の側)へ曲がる管・固定のテープとバイトブロック・
 *   カフのパイロットチューブとパイロットバルーン(頬の横に垂れる。カフ圧は点検するまで分からないので、形は変えない)
 * - NPPV: マスク(口鼻・鼻・顔全体。透明な殻とクッション)・エルボー・呼気ポート・ヘッドギアのストラップ・
 *   マスクの縁からの漏れ(鼻根部からの空気の筋。段階 1 で 2 本・2 で 4 本、吸気で濃くなる)
 * 参考にした実機の資料は docs/specs/ventilator-screen.md「機器の 3D」
 */
import { Group, PlaneGeometry, Vector3, type Mesh, type Object3D } from 'three'
import type { Kit, Vec3 } from '@/sim/ventilator/bedside/kit'
import { buildMask } from '@/sim/ventilator/bedside/maskModel'
import type { MaskKind } from '@/sim/ventilator/bedside/look'

/** 回路の端をつなぐ位置(頭の座標)と、点検の印を置く位置 */
export interface AirwayAnchors {
  /** 回路(Y ピースか一本回路)の端がつながる位置 */
  port: Vec3
  /** 回路の端から外へ向かう向き(Y ピースを置く側) */
  outward: Vec3
  sites: Partial<Record<'cuff_pilot' | 'tube_depth' | 'mask', Vec3>>
}

const _MASKS: Record<MaskKind, { at: Vec3; scale: Vec3 }> = {
  oronasal: { at: [0, 0.084, 0.032], scale: [0.048, 0.045, 0.052] },
  nasal: { at: [0, 0.095, 0.011], scale: [0.031, 0.032, 0.03] },
  full_face: { at: [0, 0.081, 0.006], scale: [0.068, 0.055, 0.091] }
}

export class AirwayModel {
  readonly anchors: AirwayAnchors
  private readonly _leaks: Mesh[] = []
  private readonly _root = new Group()
  private readonly _coupling: Mesh
  private readonly _at = new Vector3()
  private readonly _end = new Vector3()
  private readonly _up = new Vector3(0, 1, 0)

  constructor(kit: Kit, head: Object3D, kind: 'tube' | 'mask', mask: MaskKind) {
    head.add(this._root)
    this.anchors = kind === 'tube' ? this._tube(kit, this._root) : this._mask(kit, this._root, mask)
    this._coupling = kit.cylinder(
      kind === 'tube' ? 0.0085 : 0.0118,
      1,
      [0, 0, 0],
      { color: 0xb5cfda, roughness: 0.28 },
      this._root
    )
    this._at.set(...this.anchors.port).addScaledVector(new Vector3(...this.anchors.outward), -0.019)
    this._root.localToWorld(this._end.set(...this.anchors.port))
    this._connect()
  }

  /** 頭が動いても回路との間に隙間を作らない。外れは Y ピース側で表す。 */
  private _connect(): void {
    const d = this._root.worldToLocal(this._end.clone()).sub(this._at)
    this._coupling.position.copy(this._at).addScaledVector(d, 0.5)
    this._coupling.scale.y = d.length() + 0.003
    this._coupling.quaternion.setFromUnitVectors(this._up, d.normalize())
  }

  /** 頭から外す(形と材質は作った Kit が捨てる) */
  dispose(): void {
    this._root.removeFromParent()
  }

  private _tube(kit: Kit, head: Object3D): AirwayAnchors {
    const tube = { color: 0xe9f1f5, roughness: 0.3, opacity: 0.9 }
    const path: Vec3[] = [
      [0, 0.07, 0.05],
      [0, 0.13, 0.055],
      [0.02, 0.165, 0.06],
      [0.07, 0.18, 0.062]
    ]
    kit.tube(path, 0.0055, tube, head)
    const tape = new PlaneGeometry(0.119, 0.02, 24, 4)
    const vertices = tape.getAttribute('position')
    for (let i = 0; i < vertices.count; i++) {
      const x = vertices.getX(i)
      const y = vertices.getY(i)
      const t = Math.abs(x) / 0.06
      vertices.setXYZ(i, x, 0.101 - 0.034 * t * t + y * 0.17, 0.052 - y - 0.01 * t)
    }
    tape.computeVertexNormals()
    kit.mesh(tape, { color: 0xefe4d7, surface: 'linen' }, head).receiveShadow = true
    kit.roundedBox([0.022, 0.016, 0.02], [0, 0.1, 0.05], 0.003, { color: 0x5a8fc4 }, head) // バイトブロック
    kit.cylinder(0.009, 0.012, [0, 0.12, 0.054], { color: 0x2b6cb0, roughness: 0.5 }, head) // 深さの目盛りの帯
    // パイロットチューブ: チューブの横から出て、患者の左の頬の横に垂れる
    kit.tube(
      [
        [-0.006, 0.12, 0.056],
        [-0.04, 0.13, 0.07],
        [-0.075, 0.11, 0.085],
        [-0.09, 0.07, 0.1]
      ],
      0.0018,
      { color: 0xdfe8ee, roughness: 0.4 },
      head
    )
    kit.sphere(
      0.011,
      [-0.092, 0.058, 0.108],
      { color: 0xd8ecf7, roughness: 0.25, opacity: 0.85 },
      head,
      [1, 1, 1.5]
    )
    kit.cylinder(0.005, 0.016, [-0.093, 0.05, 0.13], { color: 0xf2f2f2 }, head).rotation.x =
      Math.PI / 2
    return {
      port: [0.075, 0.18, 0.062],
      outward: [1, 0.1, 0],
      sites: { cuff_pilot: [-0.092, 0.058, 0.108], tube_depth: [0, 0.12, 0.054] }
    }
  }

  private _mask(kit: Kit, head: Object3D, kind: MaskKind): AirwayAnchors {
    const { at, scale } = _MASKS[kind]
    buildMask(kit, head, at, scale)
    const top: Vec3 = [at[0], at[1] + scale[1], at[2] + scale[2] * 0.15]
    const elbow: Vec3[] = [
      top,
      [0, top[1] + 0.04, top[2] + 0.004],
      [0.05, top[1] + 0.06, top[2] + 0.005]
    ]
    kit.tube(elbow, 0.011, { color: 0xb9c8d2, roughness: 0.4, opacity: 0.9 }, head)
    kit.torus(
      0.0125,
      0.003,
      [0, top[1] + 0.03, top[2] + 0.003],
      { color: 0x5b6670 },
      head
    ).rotation.x = Math.PI / 2
    // 漏れの空気の筋(鼻根部から目の方へ)
    for (const [dx, tilt] of [
      [-0.012, -0.5],
      [0.012, 0.5],
      [-0.03, -0.9],
      [0.03, 0.9]
    ] as const) {
      const streak = kit.cylinder(
        0.0015,
        0.05,
        [dx, at[1] + scale[1] * 0.7, at[2] - scale[2] - 0.02],
        { color: 0xffffff, opacity: 0.6, roughness: 1 },
        head,
        0.006
      )
      streak.rotation.set(-Math.PI / 2, 0, tilt)
      this._leaks.push(streak)
    }
    return {
      port: [0.055, top[1] + 0.06, top[2] + 0.005],
      outward: [1, 0.1, 0],
      sites: { mask: [at[0] - scale[0] * 0.8, at[1] + scale[1] * 0.6, at[2]] }
    }
  }

  /** マスクの漏れの段階(0〜2)と吸気の量(0〜1)で、空気の筋を出す */
  update(leak: number, inspiration: number): void {
    this._connect()
    const count = leak === 0 ? 0 : leak === 1 ? 2 : 4
    this._leaks.forEach((streak, i) => {
      streak.visible = i < count && inspiration > 0.15
      streak.scale.y = 0.6 + 0.8 * Math.min(1, inspiration)
    })
  }
}
