/** ベッド脇の輸液スタンド。ポンプ、フックとバッグ、点滴筒、ルートをつなぐ。 */
import type { Object3D } from 'three'
import { buildCaster } from '@/sim/ventilator/bedside/deviceStand'
import {
  chrome,
  disc,
  graphite,
  led,
  rubber,
  seam,
  shell,
  station,
  teal
} from '@/sim/ventilator/bedside/equipment'
import type { Kit } from '@/sim/ventilator/bedside/kit'

export function infusionStand(kit: Kit, parent: Object3D) {
  const g = station(parent, [1.347, 0, -0.437], -0.58)
  kit.cylinder(0.014, 1.77, [0, 0.973, 0], chrome, g)
  kit.cylinder(0.022, 0.907, [0, 0.539, 0], seam, g)
  kit.cylinder(0.031, 0.053, [0, 1, 0], teal, g)
  for (let i = 0; i < 5; i++) {
    const spoke = station(g, [0, 0, 0], i * Math.PI * 0.4)
    kit.roundedBox([0.041, 0.024, 0.213], [0, 0.084, 0.098], 0.012, seam, spoke)
    buildCaster(kit, spoke, [0, 0, 0.18], i)
  }
  for (const side of [-1, 1]) {
    const x = side * 0.139
    kit.tube(
      [
        [0, 1.84, 0],
        [x, 1.84, 0],
        [x, 1.803, 0],
        [x * 0.78, 1.804, 0]
      ],
      0.0048,
      chrome,
      g
    )
    const bag = station(g, [x * 0.92, 1.701, 0])
    kit.roundedBox(
      [0.118, 0.183, 0.046],
      [0, 0, 0],
      0.021,
      { color: 0xd7f3fa, opacity: 0.6, roughness: 0.23 },
      bag
    )
    kit.roundedBox(
      [0.106, 0.123, 0.038],
      [0, -0.021, 0],
      0.015,
      { color: 0xb5dbe7, opacity: 0.79 },
      bag
    )
    kit.box([0.087, 0.093, 0.002], [0, 0.004, 0.024], shell, bag)
    kit.box([0.087, 0.017, 0.002], [0, 0.037, 0.025], side === 1 ? teal : seam, bag)
    for (let r = 0; r < 4; r++)
      kit.box([0.054, 0.002, 0.002], [-0.005, 0.01 - r * 0.008, 0.025], rubber, bag)
    kit.torus(0.009, 0.002, [0, 0.096, 0], shell, bag).rotation.y = Math.PI / 2
    kit.cylinder(0.009, 0.028, [0, -0.096, 0], shell, bag)
    kit.cylinder(0.007, 0.052, [0, -0.136, 0], { color: 0xaeccd9, opacity: 0.82 }, bag)
    const y = side === 1 ? 1.22 : 1.071
    kit.tube(
      [
        [x * 0.92, 1.545, 0],
        [x, 1.443, 0.025],
        [x * 1.24, y + 0.06, 0.113],
        [0.09, y, 0.114]
      ],
      0.003,
      shell,
      g
    )
    kit.roundedBox([0.24, 0.117, 0.12], [0, y, 0.07], 0.012, shell, g)
    kit.roundedBox([0.131, 0.093, 0.012], [-0.041, y, 0.131], 0.005, rubber, g)
    kit.box([0.096, 0.032, 0.007], [-0.041, y + 0.015, 0.139], graphite, g)
    for (let k = 0; k < 4; k++)
      kit.box([0.013, 0.009, 0.006], [-0.079 + k * 0.024, y - 0.026, 0.14], k === 0 ? led : seam, g)
    disc(kit, g, [0.072, y, 0.134], 0.026, 0.016, teal)
    disc(kit, g, [0.072, y, 0.145], 0.019, 0.011, shell)
  }
  kit.tube(
    [
      [0.06, 1.04, 0.12],
      [0.03, 0.83, 0.22],
      [-0.159, 0.688, 0.152],
      [-0.04, 0.676, 0.064],
      [0, 0.848, 0.021]
    ],
    0.003,
    shell,
    g
  )
}
