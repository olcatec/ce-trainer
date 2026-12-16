/** ICU・NPPV の本体。回路の継手と点検用の位置を場面の座標(m)で返す。 */
import { Vector3, type Object3D } from 'three'
import type { DeviceDisplay } from '@/sim/ventilator/bedside/deviceDisplay'
import { ventilatorCord } from '@/sim/ventilator/bedside/bedsidePower'
import { buildCart, buildHumidifier } from '@/sim/ventilator/bedside/deviceStand'
import {
  chrome,
  consoleHead,
  disc,
  graphite,
  led,
  rubber,
  seam,
  shell,
  station,
  teal
} from '@/sim/ventilator/bedside/equipment'
import type { Kit, Vec3 } from '@/sim/ventilator/bedside/kit'
import { buildSupport } from '@/sim/ventilator/bedside/hoseSupport'
import { joinStatic } from '@/sim/ventilator/bedside/staticParts'

export interface DeviceAnchors {
  support: ReturnType<typeof buildSupport>
  inspPort: Vec3
  expPort: Vec3 | null
  chamberIn: Vec3 | null
  chamberOut: Vec3 | null
  sites: { humidifier?: Vec3; exp_filter?: Vec3; gas_supply: Vec3 }
}

export function buildDevice(
  kit: Kit,
  parent: Object3D,
  nppv: boolean,
  heated: boolean,
  display?: DeviceDisplay
): DeviceAnchors {
  const g = station(parent, [0.895, 0, -0.29], -0.35)
  buildCart(kit, g, nppv ? 0.84 : 0.772)
  const local = nppv ? _nppv(kit, g, display) : _icu(kit, g, display)
  const chamber = heated ? buildHumidifier(kit, g) : null
  const world = (p: Vec3): Vec3 => {
    const v = g.localToWorld(new Vector3(...p))
    return [v.x, v.y, v.z]
  }
  const gas = world(nppv ? [0, 1, -0.207] : [0, 0.912, -0.17])
  _hoses(kit, parent, gas)
  ventilatorCord(kit, parent, g, nppv)
  const mount: Vec3 = [-0.283, 0.99, -0.038]
  kit.roundedBox([0.121, 0.065, 0.13], [-0.244, 0.99, -0.038], 0.009, rubber, g)
  kit.roundedBox([0.02, 0.092, 0.154], [-0.202, 0.99, -0.038], 0.007, chrome, g)
  disc(kit, g, [-0.283, 0.99, 0.036], 0.022, 0.033, teal)
  const support = buildSupport(kit, parent, world(mount), !nppv)
  joinStatic(kit, g)
  return {
    support,
    inspPort: world(local.insp),
    expPort: local.exp && world(local.exp),
    chamberIn: chamber && world(chamber.inlet),
    chamberOut: chamber && world(chamber.outlet),
    sites: {
      ...(chamber ? { humidifier: world(chamber.site) } : {}),
      ...(local.filter ? { exp_filter: world(local.filter) } : {}),
      gas_supply: gas
    }
  }
}

interface _Ports {
  insp: Vec3
  exp: Vec3 | null
  filter: Vec3 | null
}

function _socket(kit: Kit, g: Object3D, x: number, y: number, z: number, blue: boolean) {
  kit.roundedBox([0.103, 0.1, 0.018], [x, y, z], 0.009, rubber, g)
  disc(kit, g, [x, y, z + 0.01], 0.044, 0.014, shell)
  disc(kit, g, [x, y, z + 0.02], 0.038, 0.014, blue ? teal : seam)
  disc(kit, g, [x, y, z + 0.032], 0.028, 0.024, shell)
  disc(kit, g, [x, y, z + 0.049], 0.017, 0.026, chrome)
  if (!kit.lite)
    for (let i = 0; i < 24; i++) {
      const a = (i * Math.PI) / 12
      const grip = kit.box(
        [0.002, 0.004, 0.018],
        [x + Math.sin(a) * 0.028, y + Math.cos(a) * 0.028, z + 0.032],
        seam,
        g
      )
      grip.rotation.z = -a
    }
  kit.torus(0.014, 0.0026, [x, y, z + 0.062], blue ? teal : rubber, g)
}

function _vents(kit: Kit, g: Object3D, y: number, z: number) {
  for (let i = 0; i < 11; i++) {
    kit.box([0.083, 0.0035, 0.003], [0, y - 0.038 + i * 0.0076, z], rubber, g)
    for (const side of [-1, 1]) {
      kit.box([0.003, 0.084, 0.005], [side * 0.2, y, -0.052 + i * 0.011], rubber, g)
    }
  }
}

function _icu(kit: Kit, g: Object3D, display?: DeviceDisplay): _Ports {
  kit.roundedBox([0.399, 0.262, 0.341], [0, 0.928, 0], 0.032, shell, g)
  kit.roundedBox([0.393, 0.023, 0.336], [0, 0.813, 0], 0.01, seam, g)
  kit.roundedBox([0.414, 0.031, 0.36], [0, 0.79, 0], 0.013, rubber, g)
  kit.roundedBox([0.412, 0.032, 0.356], [0, 1.065, 0], 0.014, shell, g)
  kit.roundedBox([0.407, 0.005, 0.351], [0, 1.051, 0], 0.002, teal, g)
  kit.tube(
    [
      [-0.17, 1.031, 0.15],
      [-0.17, 1.032, 0.215],
      [-0.135, 1.032, 0.242],
      [0.135, 1.032, 0.242],
      [0.17, 1.032, 0.215],
      [0.17, 1.031, 0.15]
    ],
    0.012,
    chrome,
    g
  )
  kit.cylinder(0.014, 0.234, [0, 1.032, 0.245], rubber, g).rotation.z = Math.PI / 2
  kit.roundedBox([0.341, 0.028, 0.009], [0, 0.982, 0.171], 0.004, graphite, g)
  for (let i = 0; i < 4; i++)
    disc(kit, g, [-0.15 + i * 0.019, 0.982, 0.177], 0.004, 0.005, i === 0 ? led : seam)
  for (let i = 0; i < 6; i++) {
    const x = 0.026 + 0.019 * i
    kit.box([0.014, 0.002, 0.002], [x, 0.984, 0.177], seam, g)
    kit.box([0.008, 0.002, 0.002], [x, 0.978, 0.177], rubber, g)
  }
  for (const side of [-1, 1]) {
    for (const top of [-1, 1]) {
      disc(kit, g, [side * 0.17, 0.896 + top * 0.057, 0.17], 0.0045, 0.003, chrome)
      kit.box([0.005, 0.001, 0.001], [side * 0.17, 0.896 + top * 0.057, 0.172], rubber, g)
    }
    kit.box([0.073, 0.008, 0.003], [side * 0.118, 0.96, 0.17], side < 0 ? teal : seam, g)
  }
  _vents(kit, g, 0.9, 0.17)
  _socket(kit, g, -0.116, 0.9, 0.174, true)
  _socket(kit, g, 0.116, 0.9, 0.174, false)
  disc(kit, g, [0.116, 0.9, 0.268], 0.042, 0.075, shell)
  for (const z of [0.238, 0.268, 0.298])
    kit.torus(0.041, 0.003, [0.116, 0.9, z], z === 0.268 ? teal : seam, g)
  disc(kit, g, [0.116, 0.9, 0.31], 0.015, 0.025, chrome)
  kit.roundedBox([0.126, 0.104, 0.091], [0, 1.129, -0.046], 0.014, rubber, g)
  kit.cylinder(0.038, 0.189, [0, 1.177, -0.046], chrome, g).rotation.z = Math.PI / 2
  const screen = station(g, [0, 1.348, 0.025])
  screen.rotation.x = -0.115
  consoleHead(kit, screen, 0.484, display)
  return { insp: [-0.116, 0.9, 0.236], exp: [0.116, 0.9, 0.321], filter: [0.116, 0.9, 0.266] }
}

function _nppv(kit: Kit, g: Object3D, display?: DeviceDisplay): _Ports {
  kit.roundedBox([0.37, 0.035, 0.409], [0, 0.856, 0], 0.014, rubber, g)
  kit.roundedBox([0.4, 0.392, 0.42], [0, 1.065, 0], 0.035, shell, g)
  kit.roundedBox([0.4, 0.019, 0.415], [0, 1.013, 0], 0.008, seam, g)
  _vents(kit, g, 0.951, 0.21)
  const face = station(g, [0, 1.149, 0.206])
  face.rotation.x = -0.083
  consoleHead(kit, face, 0.34, display)
  _socket(kit, g, -0.119, 0.95, 0.209, true)
  disc(kit, g, [0.12, 0.952, 0.218], 0.022, 0.024, rubber)
  kit.torus(0.019, 0.003, [0.12, 0.952, 0.231], teal, g)
  return { insp: [-0.119, 0.95, 0.271], exp: null, filter: null }
}

function _hoses(kit: Kit, parent: Object3D, from: Vec3): void {
  const colors = [0x39985e, 0xebbf32]
  colors.forEach((color, i) => {
    const x = 0.83 + i * 0.135
    const z = -1.198
    const start: Vec3 = [from[0] + i * 0.037, from[1], from[2]]
    const end: Vec3 = [x, 1.34, z]
    disc(kit, parent, [x, 1.34, z - 0.015], 0.033, 0.045, shell)
    disc(kit, parent, [x, 1.34, z + 0.002], 0.025, 0.024, { color })
    disc(kit, parent, [x, 1.34, z + 0.021], 0.016, 0.032, chrome)
    kit.tube(
      [
        start,
        [start[0] + 0.024, 0.74, -0.707],
        [x + 0.14, 0.55 - i * 0.085, -0.969],
        [x + 0.06, 1.23, -1.116],
        [x, 1.34, -1.139],
        end
      ],
      0.008,
      { color, roughness: 0.4 },
      parent
    )
  })
}
