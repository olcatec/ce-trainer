/** ベッドヘッドユニット。保護レール、供給口、吸引器、照明。 */
import {
  emergencyRed,
  headwallOrigin,
  rackOutletX,
  ventOutletX
} from '@/sim/ventilator/bedside/bedsidePower'
import { wallSupplies } from '@/sim/ventilator/bedside/wallSupplies'
import { contactShadow } from '@/sim/ventilator/bedside/contactShadow'
import type { Object3D } from 'three'
import {
  chrome,
  disc,
  graphite,
  rubber,
  seam,
  shell,
  station,
  teal
} from '@/sim/ventilator/bedside/equipment'
import type { Kit } from '@/sim/ventilator/bedside/kit'

export function buildHeadwall(kit: Kit, parent: Object3D) {
  const g = station(parent, headwallOrigin)
  kit.roundedBox([2.94, 0.204, 0.121], [0, 0, 0], 0.013, shell, g)
  kit.roundedBox([2.89, 0.143, 0.012], [0, 0, 0.058], 0.005, { color: 0xd3dfe1 }, g)
  for (const y of [-0.08, 0.08]) {
    kit.box([2.9, 0.006, 0.015], [0, y, 0.059], seam, g)
    kit.box([2.93, 0.018, 0.012], [0, y * 1.17, 0.064], chrome, g)
  }
  kit.box([2.89, 0.008, 0.024], [0, 0.106, 0.027], { color: 0xfff2dc, emissive: 0xffd19d }, g)
  for (const x of [
    -1.33,
    -1.204,
    -1.078,
    -0.952,
    0.031,
    0.157,
    0.283,
    ventOutletX,
    1.1,
    rackOutletX
  ]) {
    const cover = x === 0.283 || x === rackOutletX ? emergencyRed : shell
    kit.roundedBox([0.1, 0.112, 0.012], [x, 0, 0.066], 0.005, cover, g)
    for (const y of [-0.025, 0.025]) {
      for (const dx of [-0.009, 0.009])
        kit.box([0.003, 0.012, 0.002], [x + dx, y, 0.072], graphite, g)
      disc(kit, g, [x, y - 0.012, 0.072], 0.0028, 0.003, rubber)
    }
  }
  for (const x of [0.58, 0.83, 0.965]) {
    kit.roundedBox([0.096, 0.107, 0.011], [x, 0, 0.065], 0.005, shell, g)
    const color = x === 0.83 ? 0x338664 : x === 0.965 ? 0xd8ad39 : 0x506679
    kit.box([0.056, 0.009, 0.003], [x, 0.042, 0.071], { color }, g)
    disc(kit, g, [x, 0, 0.072], 0.035, 0.012, seam)
    disc(kit, g, [x, 0, 0.08], 0.028, 0.011, chrome)
    disc(kit, g, [x, 0, 0.086], 0.022, 0.01, { color })
    disc(kit, g, [x, 0, 0.091], 0.014, 0.011, graphite)
  }
  for (const x of [-1.24, -0.66, 0.65, 1.275])
    kit.box([0.048, 0.047, 0.09], [x, -0.24, -0.021], seam, g)
  kit.box([2.76, 0.024, 0.02], [0, -0.24, 0.025], chrome, g)
  for (const x of [-1, -0.5, 0, 0.5, 1])
    contactShadow(kit, g, [x, -0.083, -0.033], 1.4, 0.31, 0.45, true)
  contactShadow(kit, g, [0.58, -0.28, -0.033], 0.33, 0.66, 0.62, true)
  _suction(kit, g)
  wallSupplies(kit, g)
}

function _suction(kit: Kit, parent: Object3D) {
  const g = station(parent, [0.58, 0, 0.105])
  disc(kit, g, [0, 0, -0.011], 0.029, 0.093, chrome)
  kit.cylinder(0.026, 0.089, [0, -0.023, 0.026], teal, g)
  disc(kit, g, [0, 0.058, 0.031], 0.047, 0.029, rubber)
  disc(kit, g, [0, 0.058, 0.048], 0.042, 0.007, shell)
  for (let i = 0; i <= 16; i++) {
    const a = (i - 8) * 0.26
    const pointer = kit.box(
      [0.002, i % 4 === 0 ? 0.008 : 0.004, 0.001],
      [0.034 * Math.sin(a), 0.058 + 0.034 * Math.cos(a), 0.052],
      graphite,
      g
    )
    pointer.rotation.z = -a
  }
  kit.box([0.003, 0.027, 0.002], [-0.012, 0.053, 0.053], graphite, g).rotation.z = -1.15
  kit.cylinder(0.022, 0.037, [0, -0.083, 0.026], rubber, g)
  kit.roundedBox([0.067, 0.058, 0.103], [0, -0.24, -0.031], 0.008, seam, g)
  kit.cylinder(
    0.062,
    0.172,
    [0, -0.303, 0.022],
    { color: 0x9ed4ec, opacity: 0.39, roughness: 0.21 },
    g,
    0.069
  )
  kit.cylinder(0.072, 0.022, [0, -0.207, 0.022], teal, g)
  for (let i = 0; i < 10; i++)
    kit.box(
      [i % 2 ? 0.015 : 0.026, 0.002, 0.002],
      [0, -0.233 - i * 0.014, 0.09 - i * 0.00062],
      rubber,
      g
    )
  kit.tube(
    [
      [0, -0.089, 0.027],
      [-0.056, -0.14, 0.04],
      [-0.03, -0.2, 0.02]
    ],
    0.0055,
    shell,
    g
  )
  kit.tube(
    [
      [0.033, -0.204, 0.02],
      [0.09, -0.164, 0.029],
      [0.13, -0.291, 0.036],
      [0.071, -0.617, 0.035],
      [-0.073, -0.614, 0.039],
      [-0.11, -0.259, 0.033]
    ],
    0.0043,
    { color: 0xb9d9e2, opacity: 0.85 },
    g
  )
}
