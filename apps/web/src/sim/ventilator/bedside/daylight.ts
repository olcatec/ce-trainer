import type { Group } from 'three'
import { chrome, rubber, seam, shell, station } from '@/sim/ventilator/bedside/equipment'
import type { Kit } from '@/sim/ventilator/bedside/kit'

/** 病室の外にも奥行きを持たせ、機器へ寄ったときに窓枠と遠景がずれて見えるようにする。 */
export function buildWindow(kit: Kit, parent: Group) {
  const g = station(parent, [0, 2.142, -1.312])
  const glass = kit.ownMaterial({
    color: 0xd3effa,
    emissive: 0xe0f5ff,
    roughness: 0.19,
    opacity: 0.39
  })
  const pane = kit.box([3.42, 0.9, 0.008], [0, 0, 0], shell, g)
  pane.material = glass
  for (const y of [-0.443, 0.445]) kit.box([3.53, 0.053, 0.095], [0, y, 0.02], shell, g)
  for (const x of [-1.72, -0.863, 0, 0.863, 1.72]) {
    kit.box([0.042, 0.89, 0.068], [x, 0, 0.021], shell, g)
    kit.box([0.016, 0.89, 0.005], [x + 0.02, 0, 0.054], seam, g)
  }
  kit.roundedBox([3.57, 0.032, 0.17], [0, -0.468, 0.039], 0.005, shell, g)
  for (let i = 0; i < 9; i++) {
    const y = 0.394 - i * 0.041
    kit.box([3.454, 0.005, 0.058], [0, y, 0.067], shell, g).rotation.x = 0.66
  }
  kit.box([3.453, 0.019, 0.061], [0, 0.026, 0.069], shell, g)
  for (const x of [-1.43, -0.57, 0.57, 1.43])
    kit.box([0.003, 0.419, 0.003], [x, 0.22, 0.098], seam, g)
  for (const x of [1.583, 1.598]) {
    kit.cylinder(0.002, 0.668, [x, 0.084, 0.115], shell, g)
    kit.cylinder(0.006, 0.024, [x, -0.254, 0.115], seam, g)
  }
  // 高さの違う棟と屋上の設備。手前のガラスで日中の白い反射を加える。
  const window = { color: 0x698393, emissive: 0x34495a }
  for (let i = -4; i <= 4; i++) {
    const x = i * 0.819
    const z = -3.92 + 0.43 * Math.cos(8 * i)
    const roof = 1.18 + 0.37 * Math.sin(4 * i + 0.8)
    const width = i % 3 === 0 ? 0.56 : 0.791
    const wall = { color: i % 2 ? 0xc5bfb6 : 0xb5c1c7, emissive: 0x7b838b }
    kit.box([width, 2.06, 0.51], [x, roof - 1.03, z], wall, parent)
    kit.box([width + 0.012, 0.027, 0.539], [x, roof, z], shell, parent)
    kit.box([0.213, 0.084, 0.17], [x - 0.108, roof + 0.041, z + 0.092], wall, parent)
    if (i % 2 === 0) kit.cylinder(0.006, 0.19, [x, roof + 0.159, z + 0.068], seam, parent)
    for (let j = 0; j < 10; j++) {
      kit.box(
        [width - 0.072, 0.049, 0.005],
        [x, roof - 0.079 - j * 0.094, z + 0.256],
        window,
        parent
      )
    }
    for (let j = -3; j <= 3; j++)
      kit.box([0.014, 0.97, 0.008], [x + (j * width) / 8, roof - 0.496, z + 0.261], wall, parent)
  }
}

export function ceilingRail(kit: Kit, parent: Group) {
  const boom = station(parent, [-1.39, 2.426, -0.965])
  kit.cylinder(0.058, 0.48, [0, 0.191, 0], chrome, boom)
  kit.cylinder(0.118, 0.129, [0, 0, 0], shell, boom)
  kit.cylinder(0.108, 0.023, [0, -0.073, 0], rubber, boom)
  kit.roundedBox([0.67, 0.104, 0.133], [0.27, 0, 0.017], 0.037, shell, boom)
  kit.roundedBox([0.47, 0.019, 0.009], [0.323, 0, 0.082], 0.004, seam, boom)
  kit.cylinder(0.09, 0.147, [0.544, 0, 0.01], shell, boom)
  kit.cylinder(0.039, 0.212, [0.544, -0.105, 0.01], chrome, boom)
  kit.roundedBox([0.689, 0.108, 0.133], [0.239, -0.15, 0.041], 0.036, shell, boom)
  kit.cylinder(0.05, 0.279, [-0.032, -0.252, 0.036], shell, boom)
  kit.roundedBox([0.229, 0.236, 0.194], [-0.032, -0.415, 0.036], 0.024, shell, boom)
  for (const x of [-0.104, -0.032, 0.04]) {
    kit.box([0.059, 0.14, 0.008], [x, -0.418, 0.135], seam, boom)
    for (const y of [-0.383, -0.457]) kit.box([0.045, 0.047, 0.014], [x, y, 0.139], rubber, boom)
  }
  kit.tube(
    [
      [-0.104, -0.457, 0.15],
      [-0.106, -0.491, 0.199],
      [-0.09, -0.804, 0.214],
      [-0.193, -0.914, 0.144],
      [-0.201, -0.791, 0.092],
      [-0.075, -0.492, 0.062]
    ],
    0.009,
    { color: 0x4b7f9f },
    boom
  )
}
