/** 電子カルテ用 PC と移動式の机。天板、キーボード、マウス、引き出し、配線。 */
import { contactShadow } from '@/sim/ventilator/bedside/contactShadow'
import type { Object3D } from 'three'
import type { DeviceDisplay } from '@/sim/ventilator/bedside/deviceDisplay'
import { buildCaster } from '@/sim/ventilator/bedside/deviceStand'
import {
  chrome,
  graphite,
  led,
  rubber,
  seam,
  shell,
  station,
  teal
} from '@/sim/ventilator/bedside/equipment'
import type { Kit } from '@/sim/ventilator/bedside/kit'
import { joinStatic } from '@/sim/ventilator/bedside/staticParts'

export function buildWorkstation(kit: Kit, parent: Object3D, display: DeviceDisplay) {
  const g = station(parent, [-0.975, 0, 0.045], 0.43)
  const wood = { color: 0xe2c8a5, roughness: 0.58, surface: 'oak' } as const
  for (const x of [-0.225, 0.225]) {
    kit.roundedBox([0.063, 0.045, 0.457], [x, 0.094, 0], 0.018, shell, g)
    for (const z of [-0.18, 0.18]) buildCaster(kit, g, [x, 0, z], x * 4)
  }
  kit.roundedBox([0.49, 0.05, 0.17], [0, 0.116, -0.03], 0.014, shell, g)
  kit.roundedBox([0.155, 0.52, 0.125], [0, 0.38, -0.03], 0.016, seam, g)
  kit.roundedBox([0.13, 0.28, 0.11], [0, 0.682, -0.03], 0.011, chrome, g)
  kit.roundedBox([0.49, 0.195, 0.36], [0, 0.805, -0.025], 0.025, shell, g)
  for (const y of [0.767, 0.846]) {
    kit.roundedBox([0.455, 0.074, 0.022], [0, y, 0.156], 0.007, seam, g)
    kit.roundedBox([0.45, 0.07, 0.019], [0, y, 0.16], 0.008, shell, g)
    kit.roundedBox([0.149, 0.013, 0.021], [0, y + 0.015, 0.177], 0.005, rubber, g)
  }
  kit.roundedBox([0.67, 0.044, 0.49], [0, 0.913, 0], 0.016, teal, g)
  kit.roundedBox([0.657, 0.028, 0.479], [0, 0.93, 0], 0.012, wood, g)
  kit.tube(
    [
      [-0.185, 0.912, 0.22],
      [-0.17, 0.91, 0.304],
      [0.17, 0.91, 0.304],
      [0.185, 0.912, 0.22]
    ],
    0.012,
    chrome,
    g
  )
  kit.roundedBox([0.24, 0.014, 0.16], [0, 0.951, -0.115], 0.006, rubber, g)
  kit.roundedBox([0.068, 0.33, 0.044], [0, 1.1, -0.17], 0.01, chrome, g)
  const screen = station(g, [0, 1.221, -0.091])
  screen.rotation.x = -0.11
  kit.roundedBox([0.422, 0.238, 0.071], [0, 0, -0.033], 0.03, rubber, screen)
  kit.roundedBox([0.579, 0.364, 0.034], [0, -0.006, 0], 0.012, graphite, screen)
  kit.roundedBox([0.564, 0.342, 0.004], [0, 0, 0.016], 0.002, { color: 0x101922 }, screen)
  display.panel.position.set(0, 0, 0.0198)
  display.panel.scale.set(0.555, 0.333, 1)
  screen.add(display.panel)
  kit.box([0.012, 0.002, 0.004], [0.255, -0.177, 0.016], led, screen)
  contactShadow(kit, g, [0, 0.9445, -0.105], 0.52, 0.29, 0.72)
  contactShadow(kit, g, [-0.061, 0.9445, 0.103], 0.59, 0.276, 0.77)
  contactShadow(kit, g, [0.22, 0.948, 0.11], 0.14, 0.163, 0.84)
  _keyboard(kit, g)
  joinStatic(kit, g)
  return g
}

function _keyboard(kit: Kit, parent: Object3D) {
  const board = station(parent, [-0.062, 0.951, 0.108])
  board.rotation.x = 0.065
  kit.roundedBox([0.378, 0.016, 0.133], [0, 0, 0], 0.006, rubber, board)
  for (let row = 0; row < 6; row++) {
    for (let col = 0; col < 18; col++) {
      if (row === 5 && col >= 5 && col <= 9) continue
      const wide = row === 5 && col === 4
      const pos = -0.17 + col * 0.02 + (wide ? 0.05 : 0)
      kit.box(
        [wide ? 0.117 : 0.018, 0.007, 0.017],
        [pos, 0.011, row * 0.02 - 0.05],
        graphite,
        board
      )
      if (!wide) kit.box([0.004, 0.0004, 0.001], [pos, 0.0147, row * 0.02 - 0.052], seam, board)
    }
  }
  kit.roundedBox([0.141, 0.003, 0.178], [0.22, 0.946, 0.106], 0.001, rubber, parent)
  kit.sphere(1, [0.22, 0.953, 0.107], graphite, parent, [0.032, 0.028, 0.055])
  kit.sphere(1, [0.22, 0.977, 0.09], seam, parent, [0.003, 0.005, 0.01])
  kit.tube(
    [
      [0.22, 0.96, 0.065],
      [0.23, 0.95, -0.007],
      [0.17, 0.95, -0.133],
      [0.02, 0.966, -0.186],
      [0.011, 1.094, -0.153]
    ],
    0.002,
    graphite,
    parent
  )
}
