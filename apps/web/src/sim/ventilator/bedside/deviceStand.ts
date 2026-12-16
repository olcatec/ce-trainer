import { contactShadow } from '@/sim/ventilator/bedside/contactShadow'
import { Group, type Object3D } from 'three'
import type { Kit, Vec3 } from '@/sim/ventilator/bedside/kit'

const _SHELL = { color: 0xd4dedb, roughness: 0.38 }
const _METAL = { color: 0x9ca8ad, roughness: 0.28, metalness: 0.4 }
const _DARK = { color: 0x29393d, roughness: 0.55 }

/** キャスターの車輪・軸・フォーク。 */
export function buildCaster(kit: Kit, parent: Object3D, at: Vec3, angle: number): void {
  const g = new Group()
  g.position.set(...at)
  g.rotation.y = angle
  contactShadow(kit, g, [0, 0.001, -0.01], 0.19, 0.16, 0.58)
  parent.add(g)
  kit.cylinder(0.016, 0.029, [0, 0.06, 0], _METAL, g)
  kit.roundedBox([0.045, 0.015, 0.044], [0, 0.051, -0.007], 0.006, _DARK, g)
  for (const side of [-1, 1]) {
    kit.roundedBox([0.01, 0.036, 0.033], [side * 0.02, 0.037, -0.01], 0.004, _DARK, g)
    kit.cylinder(0.011, 0.004, [side * 0.028, 0.026, -0.01], _METAL, g).rotation.z = Math.PI / 2
  }
  kit.cylinder(0.026, 0.034, [0, 0.026, -0.01], _DARK, g).rotation.z = Math.PI / 2
}

export function buildCart(kit: Kit, parent: Object3D, top: number): void {
  kit.roundedBox([0.157, top - 0.13, 0.138], [0, (top + 0.13) / 2, 0], 0.017, _SHELL, parent)
  for (const x of [-0.074, 0.074]) {
    kit.roundedBox([0.015, top - 0.15, 0.134], [x, (top + 0.13) / 2, 0], 0.007, _METAL, parent)
  }
  kit.roundedBox([0.272, 0.048, 0.263], [0, 0.132, 0], 0.019, _SHELL, parent)
  kit.roundedBox([0.185, 0.016, 0.164], [0, 0.161, 0], 0.007, _DARK, parent)
  kit.roundedBox([0.176, 0.027, 0.152], [0, top - 0.013, 0], 0.009, _DARK, parent)
  for (const z of [-0.206, 0.206]) {
    kit.roundedBox([0.55, 0.055, 0.099], [0, 0.095, z], 0.024, _SHELL, parent)
    for (const x of [-0.223, 0.223]) {
      buildCaster(kit, parent, [x, 0, z], z * 4)
      kit.roundedBox(
        [0.037, 0.008, 0.052],
        [x, 0.065, z + 0.026],
        0.004,
        { color: 0x2e9399 },
        parent
      )
    }
  }
  kit.roundedBox([0.16, 0.046, 0.428], [0, 0.097, 0], 0.02, _METAL, parent)
  // 支柱からバスケットへ伸びる固定金具と個包装の物品。
  for (const z of [-0.062, 0.027]) {
    kit.roundedBox([0.038, 0.126, 0.018], [0.077, 0.514, z], 0.003, _METAL, parent)
  }
  for (let i = 0; i < 3; i++) {
    const z = -0.082 + i * 0.061
    const h = 0.135 + i * 0.014
    kit.roundedBox(
      [0.096, h, 0.035],
      [0.143, 0.459 + h / 2, z],
      0.012,
      i % 2 ? _SHELL : { color: 0xc5e3ec },
      parent
    )
    kit.box([0.103, 0.013, 0.009], [0.144, 0.46 + h, z], { color: 0x789eaf }, parent)
    kit.box([0.071, 0.022, 0.002], [0.143, 0.42 + h, z + 0.018], _SHELL, parent)
  }
  // 支柱の横のワイヤーバスケット
  for (let i = 0; i < 5; i++) {
    const y = 0.455 + i * 0.029
    for (const x of [0.086, 0.209]) kit.box([0.004, 0.004, 0.224], [x, y, -0.02], _METAL, parent)
    for (const z of [-0.132, 0.092]) kit.box([0.125, 0.004, 0.004], [0.148, y, z], _METAL, parent)
  }
  for (let i = 0; i < 8; i++) {
    const z = -0.132 + i * 0.032
    for (const x of [0.086, 0.209]) kit.box([0.004, 0.116, 0.004], [x, 0.513, z], _METAL, parent)
    kit.box([0.13, 0.004, 0.004], [0.146, 0.455, z], _METAL, parent)
  }
}

export function buildHumidifier(kit: Kit, parent: Object3D) {
  kit.roundedBox([0.068, 0.085, 0.16], [0, 0.423, 0.07], 0.009, _DARK, parent)
  kit.roundedBox([0.152, 0.173, 0.145], [0, 0.42, 0.155], 0.016, _SHELL, parent)
  kit.roundedBox([0.082, 0.033, 0.006], [0, 0.457, 0.227], 0.002, _DARK, parent)
  kit.roundedBox(
    [0.025, 0.004, 0.003],
    [0, 0.455, 0.232],
    0.001,
    { color: 0x8cd8ab, emissive: 0x368559 },
    parent
  )
  kit.roundedBox([0.15, 0.025, 0.121], [0, 0.337, 0.268], 0.007, _DARK, parent)
  kit.cylinder(0.052, 0.014, [0, 0.355, 0.28], _METAL, parent)
  kit.cylinder(
    0.046,
    0.028,
    [0, 0.375, 0.28],
    { color: 0x63afd0, roughness: 0.15, opacity: 0.72 },
    parent
  )
  kit.cylinder(
    0.05,
    0.087,
    [0, 0.396, 0.28],
    { color: 0xe2f5ff, roughness: 0.16, opacity: 0.38 },
    parent,
    0.047
  )
  kit.cylinder(0.048, 0.009, [0, 0.44, 0.28], _SHELL, parent)
  for (const y of [0.361, 0.432]) {
    kit.torus(0.049, 0.0024, [0, y, 0.28], _METAL, parent).rotation.x = Math.PI / 2
  }
  for (let i = 0; i < 6; i++) {
    kit.box(
      [i % 2 === 0 ? 0.015 : 0.008, 0.0013, 0.002],
      [0.009, 0.376 + i * 0.009, 0.329 - i * 0.00035],
      _DARK,
      parent
    )
  }
  for (const x of [-0.025, 0.025]) {
    kit.cylinder(0.012, 0.025, [x, 0.452, 0.28], _SHELL, parent, 0.01)
    kit.torus(0.011, 0.0018, [x, 0.462, 0.28], _METAL, parent).rotation.x = Math.PI / 2
  }
  return {
    inlet: [-0.025, 0.47, 0.28] satisfies Vec3,
    outlet: [0.025, 0.47, 0.28] satisfies Vec3,
    site: [0, 0.4, 0.33] satisfies Vec3
  }
}
