import { ExtrudeGeometry, Path, Shape, type Object3D } from 'three'
import { buildCover } from '@/sim/ventilator/bedside/bedspread'
import { buildRail } from '@/sim/ventilator/bedside/bedRail'
import { buildCaster } from '@/sim/ventilator/bedside/deviceStand'
import { chrome, disc, rubber, seam, shell, teal } from '@/sim/ventilator/bedside/equipment'
import type { Kit } from '@/sim/ventilator/bedside/kit'

const _LINEN = { color: 0xeaf1f4, roughness: 0.98, surface: 'linen' } as const
const _TRIM = { color: 0x557d8a, roughness: 0.45 }

export function buildBed(kit: Kit, parent: Object3D): void {
  kit.roundedBox([0.96, 0.09, 2.06], [0, 0.448, 0], 0.026, _TRIM, parent)
  kit.roundedBox([0.88, 0.12, 1.04], [0, 0.56, 0.509], 0.045, _LINEN, parent)
  for (const x of [-0.42, 0.42]) {
    kit.roundedBox([0.078, 0.079, 1.94], [x, 0.126, 0], 0.019, shell, parent)
    for (const z of [-0.92, 0.92]) {
      kit.roundedBox([0.052, 0.32, 0.065], [x, 0.255, z], 0.012, chrome, parent)
      kit.cylinder(0.051, 0.072, [x, 0.119, z], shell, parent)
      kit.cylinder(0.046, 0.015, [x, 0.082, z], rubber, parent)
      buildCaster(kit, parent, [x, 0, z], x * 1.8)
      kit.roundedBox([0.045, 0.013, 0.066], [x, 0.076, z + 0.046], 0.006, teal, parent)
    }
    buildRail(kit, parent, x < 0 ? -1 : 1)
  }
  for (const sign of [-1, 1]) {
    const z = 1.057 * sign
    kit.roundedBox([0.847, 0.063, 0.091], [0, 0.125, sign * 0.844], 0.018, shell, parent)
    kit.roundedBox([0.698, 0.067, 0.102], [0, 0.126, sign * 0.844], 0.018, seam, parent)
    kit.roundedBox([0.16, 0.104, 0.151], [0, 0.172, sign * 0.844], 0.021, shell, parent)
    kit.cylinder(0.051, 0.274, [0, 0.281, sign * 0.844], chrome, parent)
    kit.cylinder(0.071, 0.083, [0, 0.383, sign * 0.844], rubber, parent)
    _board(kit, parent, z, sign)
  }
  buildCover(kit, parent)
}

function _board(kit: Kit, parent: Object3D, z: number, sign: number) {
  const panel = new Shape()
  panel.moveTo(-0.401, 0.443)
  panel.lineTo(0.401, 0.443)
  panel.quadraticCurveTo(0.466, 0.443, 0.466, 0.512)
  panel.lineTo(0.466, 0.766)
  panel.bezierCurveTo(0.442, 1.006, 0.202, 0.795, 0, 0.796)
  panel.bezierCurveTo(-0.202, 0.795, -0.442, 1.006, -0.466, 0.766)
  panel.lineTo(-0.466, 0.512)
  panel.quadraticCurveTo(-0.466, 0.443, -0.401, 0.443)
  for (const x of [-0.309, 0.309]) {
    const slot = new Path()
    slot.absellipse(x, 0.792, 0.114, 0.048, 0, Math.PI * 2, true, Math.sign(x) * 0.125)
    panel.holes.push(slot)
  }
  const shape = new ExtrudeGeometry(panel, {
    depth: 0.036,
    bevelSize: 0.015,
    bevelThickness: 0.015,
    curveSegments: kit.lite ? 7 : 16,
    bevelSegments: kit.lite ? 2 : 5
  })
  shape.translate(0, 0, -0.018)
  kit.mesh(shape, shell, parent).position.z = z
  kit.roundedBox([0.797, 0.221, 0.022], [0, 0.595, z + sign * 0.033], 0.01, seam, parent)
  kit.roundedBox(
    [0.781, 0.2, 0.022],
    [0, 0.595, z + sign * 0.035],
    0.011,
    { color: 0xc5af94, roughness: 0.56, surface: 'oak' },
    parent
  )
  if (sign < 0) return
  kit.roundedBox([0.358, 0.115, 0.028], [0, 0.594, z + 0.05], 0.014, shell, parent)
  kit.roundedBox([0.337, 0.098, 0.009], [0, 0.594, z + 0.064], 0.004, rubber, parent)
  for (let i = -2; i <= 2; i++) {
    const x = i * 0.063
    disc(kit, parent, [x, 0.594, z + 0.071], 0.022, 0.007, i === 0 ? teal : shell)
    if (i !== 0)
      for (const s of [-1, 1]) {
        kit.box(
          [0.013, 0.004, 0.002],
          [x + s * 0.004, 0.594, z + 0.075],
          rubber,
          parent
        ).rotation.z = s * Math.sign(i) * 0.66
      }
  }
}
