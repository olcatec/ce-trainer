/**
 * 呼吸器の本体・台車・加温加湿器・壁の配管(場面の座標の固定の物)。1 社を写さず、複数の機種に共通の形にする:
 * - ICU 用: 5 本脚のキャスターの台・支柱・本体の箱(幅 40 cm)・上の画面(後ろへ少し傾ける)・前面の吸気口と呼気口
 *   (呼気口に呼気側のフィルター)。全体の高さ 1.35 m ほど。中立の灰色系。ロゴ・社名は出さない
 * - NPPV 専用機: 台車に載る小さめの箱(幅 39 cm)の前面に画面と、一本回路の出口
 * - 加温加湿器: 支柱の低い位置(患者より低く)に本体と、透明なチャンバー(水が見える)
 * - 酸素(緑)と空気(黄)のホース・電源のコードは本体の後ろから壁の配管へ
 * 参考にした資料は docs/specs/ventilator-screen.md「機器の 3D」
 */
import { Group, Vector3, type Object3D } from 'three'
import type { Kit, Vec3 } from './kit'

export interface DeviceAnchors {
  /** 吸気口(一本回路の出口) */
  inspPort: Vec3
  /** 呼気側のフィルターの出口(NPPV は無い) */
  expPort: Vec3 | null
  /** 加温加湿器のチャンバーの入口と出口(人工鼻の症例は無い) */
  chamberIn: Vec3 | null
  chamberOut: Vec3 | null
  sites: { humidifier?: Vec3; exp_filter?: Vec3; gas_supply: Vec3 }
}

const _BODY = { color: 0xdde1e6, roughness: 0.55 }
const _TRIM = { color: 0xb5bcc5, roughness: 0.6 }
const _DARK = { color: 0x2f3439, roughness: 0.5 }
/** 置く位置と向き(前面が患者とベッドの足の方を向く) */
const _AT: Vec3 = [0.98, 0, -0.62]
const _TURN = -0.93

export function buildDevice(
  kit: Kit,
  parent: Object3D,
  nppv: boolean,
  heated: boolean
): DeviceAnchors {
  const g = new Group()
  g.position.set(..._AT)
  g.rotation.y = _TURN
  parent.add(g)
  _cart(kit, g, nppv ? 0.74 : 0.62)
  const local: Record<string, Vec3> = nppv ? _nppv(kit, g) : _icu(kit, g)
  if (heated) Object.assign(local, _humidifier(kit, g))
  g.updateWorldMatrix(true, true)
  const world = (p: Vec3 | undefined): Vec3 | null => {
    if (!p) return null
    const v = g.localToWorld(new Vector3(...p))
    return [v.x, v.y, v.z]
  }
  const gas = world(nppv ? [0, 1.0, -0.22] : [0, 0.92, -0.16])!
  _hoses(kit, parent, gas)
  return {
    inspPort: world(local.insp)!,
    expPort: world(local.exp),
    chamberIn: world(local.chamberIn),
    chamberOut: world(local.chamberOut),
    sites: {
      ...(local.chamber ? { humidifier: world(local.chamber)! } : {}),
      ...(local.filter ? { exp_filter: world(local.filter)! } : {}),
      gas_supply: gas
    }
  }
}

function _cart(kit: Kit, g: Object3D, poleTop: number): void {
  kit.cylinder(0.07, 0.06, [0, 0.09, 0], _TRIM, g)
  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI * 2) / 5
    const leg = kit.box(
      [0.05, 0.035, 0.28],
      [Math.sin(a) * 0.15, 0.075, Math.cos(a) * 0.15],
      _TRIM,
      g
    )
    leg.rotation.y = a
    kit.sphere(0.034, [Math.sin(a) * 0.28, 0.034, Math.cos(a) * 0.28], { color: 0x30353b }, g)
  }
  kit.cylinder(
    0.026,
    poleTop - 0.1,
    [0, 0.1 + (poleTop - 0.1) / 2, 0],
    { color: 0xc8ced5, roughness: 0.4 },
    g
  )
}

function _icu(kit: Kit, g: Object3D): Record<string, Vec3> {
  kit.box([0.4, 0.36, 0.3], [0, 0.82, 0], _BODY, g)
  kit.box([0.38, 0.12, 0.012], [0, 0.71, 0.152], _TRIM, g) // 前面の口の帯
  for (const x of [-0.215, 0.215]) kit.box([0.025, 0.18, 0.05], [x, 0.86, 0.06], _TRIM, g) // 取っ手
  const port = kit.cylinder(0.016, 0.04, [-0.11, 0.71, 0.175], { color: 0x8c96a1 }, g)
  port.rotation.x = Math.PI / 2
  // 呼気口に付けた呼気側のフィルター(白い円柱に青い帯)
  kit.cylinder(0.018, 0.03, [0.11, 0.71, 0.168], { color: 0x8c96a1 }, g).rotation.x = Math.PI / 2
  kit.cylinder(
    0.042,
    0.085,
    [0.11, 0.71, 0.225],
    { color: 0xf3f5f7, roughness: 0.4 },
    g
  ).rotation.x = Math.PI / 2
  kit.cylinder(0.044, 0.012, [0.11, 0.71, 0.225], { color: 0x3b82c4 }, g).rotation.x = Math.PI / 2
  kit.box([0.06, 0.1, 0.05], [0, 1.04, -0.02], _TRIM, g) // 画面の腕
  const screen = new Group()
  screen.position.set(0, 1.22, 0.0)
  screen.rotation.x = -0.22
  g.add(screen)
  kit.box([0.46, 0.31, 0.045], [0, 0, 0], _DARK, screen)
  kit.box([0.41, 0.26, 0.004], [0, 0, 0.024], { color: 0x0b1220, emissive: 0x0b1220 }, screen)
  // 画面の中は波形の帯と数値の欄の気配だけ(実機の画面は写さない)
  for (const [y, color] of [
    [0.07, 0xf2c94c],
    [0.0, 0x56ccf2],
    [-0.07, 0x6fcf97]
  ] as const) {
    kit.box([0.26, 0.006, 0.002], [-0.06, y, 0.027], { color, emissive: color }, screen)
  }
  for (const y of [0.08, 0.02, -0.04, -0.1])
    kit.box([0.08, 0.035, 0.002], [0.15, y, 0.027], { color: 0x1f2a3a, emissive: 0x1f2a3a }, screen)
  return { insp: [-0.11, 0.71, 0.2], exp: [0.11, 0.71, 0.27], filter: [0.11, 0.71, 0.24] }
}

function _nppv(kit: Kit, g: Object3D): Record<string, Vec3> {
  kit.box([0.3, 0.03, 0.36], [0, 0.755, 0], _TRIM, g) // 台
  kit.box([0.39, 0.33, 0.42], [0, 0.94, 0], _BODY, g)
  const face = new Group()
  face.position.set(-0.03, 1.0, 0.212)
  face.rotation.x = -0.12
  g.add(face)
  kit.box([0.27, 0.19, 0.012], [0, 0, 0], _DARK, face)
  kit.box([0.24, 0.16, 0.003], [0, 0, 0.007], { color: 0x0b1220, emissive: 0x0b1220 }, face)
  for (const [y, color] of [
    [0.04, 0xf2c94c],
    [-0.02, 0x56ccf2]
  ] as const) {
    kit.box([0.16, 0.005, 0.002], [-0.02, y, 0.01], { color, emissive: color }, face)
  }
  const knob = kit.cylinder(0.025, 0.02, [0.15, 0.95, 0.22], _DARK, g)
  knob.rotation.x = Math.PI / 2
  kit.cylinder(0.016, 0.04, [0.13, 0.83, 0.225], { color: 0x8c96a1 }, g).rotation.x = Math.PI / 2
  return { insp: [0.13, 0.83, 0.25] }
}

function _humidifier(kit: Kit, g: Object3D): Record<string, Vec3> {
  kit.box([0.05, 0.05, 0.08], [0, 0.42, 0.06], _TRIM, g) // 支柱の金具
  kit.box([0.14, 0.17, 0.14], [0, 0.42, 0.16], { color: 0xeceef1, roughness: 0.6 }, g)
  kit.box([0.07, 0.03, 0.004], [0, 0.46, 0.232], { color: 0x14202e, emissive: 0x0f2a1c }, g) // 表示
  kit.box([0.15, 0.015, 0.1], [0, 0.34, 0.275], _TRIM, g) // 加温板
  kit.cylinder(0.05, 0.09, [0, 0.393, 0.28], { color: 0xe8f2f8, roughness: 0.15, opacity: 0.45 }, g)
  kit.cylinder(0.046, 0.03, [0, 0.364, 0.28], { color: 0x6fb3e0, roughness: 0.15, opacity: 0.7 }, g) // 水
  kit.cylinder(0.012, 0.03, [-0.025, 0.452, 0.28], { color: 0xb9c8d2 }, g)
  kit.cylinder(0.012, 0.03, [0.025, 0.452, 0.28], { color: 0xb9c8d2 }, g)
  return {
    chamberIn: [-0.025, 0.47, 0.28],
    chamberOut: [0.025, 0.47, 0.28],
    chamber: [0, 0.4, 0.33]
  }
}

/** 本体の後ろから壁の配管へ(酸素は緑・空気は黄・電源は灰) */
function _hoses(kit: Kit, parent: Object3D, from: Vec3): void {
  kit.box([0.42, 0.16, 0.04], [1.42, 1.32, -1.3], { color: 0xd7dbe0, roughness: 0.6 }, parent) // 壁の配管
  const ends: Array<[number, number]> = [
    [1.3, 0x2e9e5b],
    [1.42, 0xf2c230],
    [1.56, 0x6b7280]
  ]
  ends.forEach(([x, color], i) => {
    const y = i === 2 ? 0.3 : 1.3
    kit.tube(
      [from, [from[0] + 0.12, from[1] - 0.3, from[2] - 0.1], [x, y - 0.25, -1.15], [x, y, -1.27]],
      0.007,
      { color, roughness: 0.7 },
      parent
    )
  })
}
