import type { Object3D } from 'three'
import { pillow } from '@/sim/ventilator/bedside/pillow'
import { contactShadow } from '@/sim/ventilator/bedside/contactShadow'
import { rubber, seam, shell, teal } from '@/sim/ventilator/bedside/equipment'
import type { Kit } from '@/sim/ventilator/bedside/kit'

export function buildBedding(kit: Kit, b: Object3D): void {
  const linen = { color: 0xe7f0f4, roughness: 1, surface: 'linen' } as const
  kit.roundedBox([0.88, 0.12, 0.95], [0, -0.06, -0.47], 0.045, linen, b)
  pillow(kit, b)
  contactShadow(kit, b, [0, 0.001, -0.727], 0.903, 0.696, 0.42)
  contactShadow(kit, b, [0, 0.001, -0.278], 1.007, 1.18, 0.6)
  for (const x of [-0.201, 0.201]) contactShadow(kit, b, [x, 0.002, -0.25], 0.27, 0.95, 0.44)
}

export function buildLeads(kit: Kit, b: Object3D): void {
  kit.roundedBox([0.061, 0.024, 0.083], [-0.311, 0.022, -0.421], 0.009, rubber, b)
  for (let i = 0; i < 4; i++)
    kit.roundedBox([0.009, 0.008, 0.018], [-0.329 + i * 0.012, 0.033, -0.447], 0.003, shell, b)
  kit.tube(
    [
      [-0.311, 0.02, -0.435],
      [-0.284, 0.023, -0.484],
      [-0.199, 0.021, -0.552],
      [-0.111, 0.043, -0.548],
      [0, 0.072, -0.512]
    ],
    0.0034,
    shell,
    b
  )
  kit.tube(
    [
      [-0.311, 0.02, -0.4],
      [-0.325, 0.022, -0.276],
      [-0.256, 0.033, -0.261],
      [-0.217, 0.065, -0.304]
    ],
    0.004,
    rubber,
    b
  )
  kit.tube(
    [
      [-0.291, 0.013, -0.4],
      [-0.288, 0.008, -0.211],
      [-0.278, 0.011, -0.092],
      [-0.214, 0.027, -0.062]
    ],
    0.0032,
    shell,
    b
  )
}

export function sleeve(kit: Kit, arm: Object3D, side: number, forearm: Object3D): void {
  const cuff = kit.cylinder(
    0.048,
    side < 0 ? 0.1 : 0.019,
    [side * 0.055, 0, 0.165],
    side < 0 ? rubber : { color: 0x618ba1 },
    arm
  )
  cuff.rotation.set(Math.PI / 2, 0, -side * 0.32)
  const hem = kit.cylinder(
    0.048,
    0.026,
    [side * 0.069, -0.004, 0.22],
    { color: 0x9dbcc7, surface: 'gown' },
    arm,
    0.05
  )
  hem.rotation.x = Math.PI / 2
  kit.torus(0.047, 0.002, [side * 0.069, -0.004, 0.232], { color: 0x789ba9 }, arm)
  if (side < 0) {
    kit.roundedBox([0.036, 0.008, 0.054], [-0.056, 0.046, 0.167], 0.003, seam, arm).rotation.y =
      -0.32
    kit.cylinder(0.031, 0.022, [-0.058, 0.002, 0.398], shell, forearm).rotation.x = Math.PI / 2
    kit.roundedBox([0.026, 0.008, 0.016], [-0.058, 0.032, 0.399], 0.002, teal, forearm)
  }
}
