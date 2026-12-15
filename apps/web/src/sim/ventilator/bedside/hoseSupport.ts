import type { Object3D } from 'three'
import { chrome, rubber, shell, teal } from '@/sim/ventilator/bedside/equipment'
import type { Kit, Vec3 } from '@/sim/ventilator/bedside/kit'

/** 柵に留めた伸縮式の回路支持具。クリップの中心を蛇腹の通過点にも使う。 */
export function buildSupport(kit: Kit, root: Object3D, double: boolean): { insp: Vec3; exp: Vec3 } {
  const x = 0.474
  const z = -0.286
  kit.roundedBox([0.071, 0.061, 0.062], [x, 0.83, z], 0.012, rubber, root)
  kit.cylinder(0.018, 0.031, [x + 0.042, 0.83, z], teal, root).rotation.z = Math.PI / 2
  kit.cylinder(0.014, 0.145, [x, 0.92, z], shell, root)
  kit.cylinder(0.017, 0.027, [x, 0.983, z], rubber, root)
  kit.cylinder(0.009, 0.108, [x, 1.046, z], chrome, root)
  kit.roundedBox([0.026, 0.018, double ? 0.126 : 0.042], [x, 1.098, z], 0.008, rubber, root)
  const offset = double ? 0.047 : 0
  for (const dz of double ? [-offset, offset] : [0]) {
    const clip = kit.torus(0.016, 0.004, [x, 1.121, z + dz], teal, root, Math.PI * 1.54)
    clip.rotation.set(0, Math.PI / 2, Math.PI * 0.73)
  }
  return { insp: [x, 1.121, z - offset], exp: [x, 1.121, z + offset] }
}
