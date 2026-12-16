/** 病室の単位は m。機器の正面はローカル座標の +Z。 */
import { Group, type Object3D } from 'three'
import type { DeviceDisplay } from '@/sim/ventilator/bedside/deviceDisplay'
import type { Kit, Look, Vec3 } from '@/sim/ventilator/bedside/kit'

export const shell = { color: 0xe7eef1, roughness: 0.39 }
export const seam = { color: 0x8396a3, roughness: 0.48 }
export const graphite = { color: 0x213448, roughness: 0.37 }
export const rubber = { color: 0x475e74, roughness: 0.57 }
export const chrome = { color: 0xe1e6e9, metalness: 0.88, roughness: 0.195 }
export const teal = { color: 0x299d9d, roughness: 0.38 }
export const led = { color: 0x42ffce, emissive: 0x52ffd0 }

export function station(parent: Object3D, at: Vec3, yaw = 0): Group {
  const g = new Group()
  parent.add(g)
  g.position.set(...at)
  g.rotation.y = yaw
  return g
}

export function disc(kit: Kit, g: Object3D, at: Vec3, r: number, depth: number, look: Look): void {
  kit.cylinder(r, depth, at, look, g).rotation.x = Math.PI / 2
}

/** 画面・遮光枠・下の物理キー。背面に配線のカバーを置く。 */
export function consoleHead(
  kit: Kit,
  g: Object3D,
  width: number,
  display: DeviceDisplay | undefined,
  monitor = false
): void {
  const scale = width / 0.5
  const height = width * (monitor ? 0.56 : 652 / 1200)
  const outer = height + 0.081 * scale
  const inset = 0.021 * scale
  const y = -0.016 * scale
  kit.roundedBox([width * 0.92, outer * 0.87, 0.078], [0, y, -0.034], 0.025, seam, g)
  kit.roundedBox([width + 2 * inset, outer, 0.056], [0, y, 0], 0.022, shell, g)
  kit.roundedBox(
    [width + 1.2 * inset, outer - 0.014 * scale, 0.015],
    [0, y, 0.025],
    0.007,
    graphite,
    g
  )
  kit.roundedBox(
    [width + 0.005, height + 0.005, 0.004],
    [0, 0, 0.033],
    0.001,
    { color: 0x0c1622 },
    g
  )
  if (display) {
    const panel = display.panel
    panel.position.set(0, 0, 0.0362)
    panel.scale.set(width, height, 1)
    g.add(panel)
  }
  const keys = station(g, [0, -height / 2 - 0.025 * scale, 0.033])
  keys.scale.setScalar(scale)
  for (let i = 0; i < 4; i++) {
    const x = 0.026 + i * 0.046
    kit.roundedBox([0.041, 0.024, 0.006], [x, 0, 0.002], 0.003, rubber, keys)
    kit.roundedBox(
      [0.037, 0.02, 0.008],
      [x, 0, 0.004],
      0.003,
      i === 0 ? { color: 0xecbb62 } : i === 3 ? teal : seam,
      keys
    )
    for (let j = 0; j <= i % 3; j++)
      kit.box([0.015, 0.0015, 0.001], [x, j * 0.004 - (i % 3) * 0.002, 0.008], shell, keys)
  }
  disc(kit, keys, [0.221, 0, 0.003], 0.021, 0.012, rubber)
  disc(kit, keys, [0.221, 0, 0.009], 0.018, 0.014, teal)
  if (!kit.lite)
    for (let i = 0; i < 24; i++) {
      const a = (i * Math.PI) / 12
      kit.box(
        [0.0012, 0.002, 0.01],
        [0.221 + 0.018 * Math.sin(a), 0.018 * Math.cos(a), 0.01],
        rubber,
        keys
      ).rotation.z = -a
    }
  disc(kit, keys, [0.221, 0, 0.017], 0.015, 0.006, chrome)
  kit.box([0.002, 0.008, 0.001], [0.221, 0.008, 0.0205], graphite, keys)
  disc(kit, keys, [-0.23, 0, 0.002], 0.014, 0.006, teal)
  kit.torus(0.007, 0.001, [-0.23, 0, 0.006], shell, keys, Math.PI * 1.65).rotation.z = 2.13
  kit.box([0.002, 0.009, 0.002], [-0.23, 0.006, 0.006], shell, keys)
  for (let i = 0; i < 3; i++)
    kit.box([0.011, 0.004, 0.002], [-0.189 + i * 0.022, 0, 0], i === 0 ? led : seam, keys)
  kit.roundedBox(
    [0.17 * scale, 0.008, 0.019],
    [0, height / 2 + 0.026 * scale, 0],
    0.004,
    { color: 0xb4d8dd, roughness: 0.2 },
    g
  )
}
