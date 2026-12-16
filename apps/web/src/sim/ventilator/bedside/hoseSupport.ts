import { Group, Vector3, type Object3D } from 'three'
import { chrome, disc, rubber, seam, teal } from '@/sim/ventilator/bedside/equipment'
import type { Kit, Vec3 } from '@/sim/ventilator/bedside/kit'
import { joinStatic } from '@/sim/ventilator/bedside/staticParts'

const _ENAMEL = { color: 0xe5e4dd, roughness: 0.31, metalness: 0.17 }
const _JOINT = { color: 0x37434d, roughness: 0.41, metalness: 0.32 }

/** 呼吸器の左側面に固定した支持アーム。回路の交換時にもアームの位置は変わらない。 */
export function buildSupport(kit: Kit, parent: Object3D, mount: Vec3, double: boolean) {
  const root = new Group()
  parent.add(root)
  const [x, y, z] = mount
  const base: Vec3 = [x, y + 0.132, z]
  const elbow: Vec3 = [0.469, 1.566, -0.47]
  const wrist: Vec3 = [0.342, 1.371, -0.519]
  const swivel: Vec3 = [0.347, 1.211, -0.504]
  kit.cylinder(0.015, 0.157, [x, y + 0.061, z], chrome, root)
  kit.cylinder(0.023, 0.039, [x, y + 0.038, z], rubber, root)
  kit.cylinder(0.021, 0.013, [x, y + 0.061, z], teal, root)
  _link(kit, root, base, elbow, true)
  _link(kit, root, elbow, wrist, false)
  _link(kit, root, wrist, swivel, false)
  for (const pivot of [base, elbow, wrist]) _joint(kit, root, pivot)
  const [cx, cy, cz] = swivel
  kit.cylinder(0.015, 0.035, swivel, _JOINT, root)
  kit.cylinder(0.009, 0.046, [cx, cy - 0.033, cz], chrome, root)
  // レールを手前に少し傾け、正面からもそれぞれの枝を追えるようにする。
  const holder = kit.roundedBox(
    [0.026, 0.016, double ? 0.122 : 0.04],
    [cx, cy - 0.055, cz],
    0.007,
    rubber,
    root
  )
  holder.rotation.x = double ? 0.245 : 0
  const offset = double ? 0.043 : 0
  const center = (dz: number): Vec3 => [cx, cy - 0.08 - Math.tan(holder.rotation.x) * dz, cz + dz]
  const insp = center(-offset)
  const exp = center(offset)
  for (const at of double ? [insp, exp] : [insp]) {
    const clip = kit.torus(0.0167, 0.0046, at, teal, root, Math.PI * 1.58)
    clip.rotation.set(0, Math.PI / 2, -Math.PI * 0.29)
    kit.roundedBox([0.019, 0.014, 0.02], [cx, at[1] + 0.017, at[2]], 0.004, teal, root)
  }
  joinStatic(kit, root)
  return { insp, exp }
}

/** 関節間の塗装された角パイプと、根元のリンク機構。 */
function _link(kit: Kit, parent: Object3D, a: Vec3, b: Vec3, twin: boolean) {
  const group = new Group()
  parent.add(group)
  const axis = new Vector3(...b).sub(new Vector3(...a))
  const length = axis.length()
  group.position.set(...a)
  group.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), axis.normalize())
  kit.roundedBox([0.027, length, 0.024], [0, length / 2, 0], 0.006, _ENAMEL, group)
  for (const t of [0.034, length - 0.034]) {
    kit.roundedBox([0.029, 0.009, 0.026], [0, t, 0], 0.004, seam, group)
  }
  if (!twin) return
  kit.cylinder(0.005, length, [0.027, length / 2, 0], chrome, group)
  kit.cylinder(0.01, length * 0.48, [0.027, length * 0.28, 0], _JOINT, group)
  for (const t of [0.01, length - 0.01]) {
    kit.roundedBox([0.048, 0.021, 0.021], [0.014, t, 0], 0.006, _JOINT, group)
  }
}

function _joint(kit: Kit, g: Object3D, [x, y, z]: Vec3) {
  disc(kit, g, [x, y, z], 0.031, 0.042, _JOINT)
  disc(kit, g, [x, y, z + 0.02], 0.024, 0.008, seam)
  disc(kit, g, [x, y, z + 0.03], 0.018, 0.016, rubber)
  disc(kit, g, [x, y, z + 0.039], 0.01, 0.003, chrome)
  if (!kit.lite)
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6
      disc(
        kit,
        g,
        [x + 0.017 * Math.cos(a), y + 0.017 * Math.sin(a), z + 0.031],
        0.002,
        0.011,
        rubber
      )
    }
}
