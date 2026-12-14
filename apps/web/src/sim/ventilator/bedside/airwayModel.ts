/**
 * 頭に付くもの(頭の座標で作り、頭と一緒に動く)。
 * - 気管チューブ: 口から出て患者の右(呼吸器の側)へ曲がる管・固定のテープとバイトブロック・
 *   カフのパイロットチューブとパイロットバルーン(頬の横に垂れる。カフ圧は点検するまで分からないので、形は変えない)
 * - NPPV: マスク(口鼻・鼻・顔全体。透明な殻とクッション)・エルボー・呼気ポート・ヘッドギアのストラップ・
 *   マスクの縁からの漏れ(鼻根部からの空気の筋。段階 1 で 2 本・2 で 4 本、吸気で濃くなる)
 * 参考にした実機の資料は docs/specs/ventilator-screen.md「機器の 3D」
 */
import { Group, type Mesh, type Object3D } from 'three'
import type { Kit, Vec3 } from './kit'
import type { MaskKind } from './look'

/** 回路の端をつなぐ位置(頭の座標)と、点検の印を置く位置 */
export interface AirwayAnchors {
  /** 回路(Y ピースか一本回路)の端がつながる位置 */
  port: Vec3
  /** 回路の端から外へ向かう向き(Y ピースを置く側) */
  outward: Vec3
  sites: Partial<Record<'cuff_pilot' | 'tube_depth' | 'mask', Vec3>>
}

const _MASKS: Record<MaskKind, { at: Vec3; scale: Vec3 }> = {
  oronasal: { at: [0, 0.078, 0.022], scale: [0.058, 0.045, 0.072] },
  nasal: { at: [0, 0.092, -0.002], scale: [0.034, 0.032, 0.045] },
  full_face: { at: [0, 0.074, -0.012], scale: [0.086, 0.055, 0.112] }
}

export class AirwayModel {
  readonly anchors: AirwayAnchors
  private readonly _leaks: Mesh[] = []
  private readonly _root = new Group()

  constructor(kit: Kit, head: Object3D, kind: 'tube' | 'mask', mask: MaskKind) {
    head.add(this._root)
    this.anchors = kind === 'tube' ? this._tube(kit, this._root) : this._mask(kit, this._root, mask)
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
    kit.box([0.11, 0.006, 0.022], [0, 0.093, 0.05], { color: 0xfafafa }, head) // 固定のテープ
    kit.box([0.022, 0.016, 0.02], [0, 0.1, 0.05], { color: 0x5a8fc4 }, head) // バイトブロック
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
    const shell = kit.mesh(
      kit.domeGeometry(),
      { color: 0xdcecf5, roughness: 0.2, opacity: 0.55 },
      head
    )
    shell.position.set(...at)
    shell.scale.set(...scale)
    const cushion = kit.torus(1, 0.12, at, { color: 0xc4d3dc, roughness: 0.6, opacity: 0.9 }, head)
    cushion.rotation.x = Math.PI / 2
    cushion.scale.set(scale[0], scale[2], scale[1] * 0.5)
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
    // ヘッドギア: 頭の後ろを回る 2 本のストラップ
    for (const z of [scale[2] * 0.4 + at[2], at[2] - scale[2] * 0.7]) {
      const strap = kit.torus(
        0.113,
        0.006,
        [0, 0, z],
        { color: 0x4b5563, roughness: 1 },
        head,
        Math.PI + 0.9
      )
      strap.rotation.z = Math.PI - 0.45
    }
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
      sites: { mask: [at[0] + scale[0] * 0.8, at[1] + scale[1] * 0.6, at[2]] }
    }
  }

  /** マスクの漏れの段階(0〜2)と吸気の量(0〜1)で、空気の筋を出す */
  update(leak: number, inspiration: number): void {
    const count = leak === 0 ? 0 : leak === 1 ? 2 : 4
    this._leaks.forEach((streak, i) => {
      streak.visible = i < count && inspiration > 0.15
      streak.scale.y = 0.6 + 0.8 * Math.min(1, inspiration)
    })
  }
}
