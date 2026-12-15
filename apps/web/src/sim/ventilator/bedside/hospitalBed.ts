import { DoubleSide, PlaneGeometry, type Object3D } from 'three'
import { buildCaster } from '@/sim/ventilator/bedside/deviceStand'
import { chrome, rubber, seam, shell, teal } from '@/sim/ventilator/bedside/equipment'
import type { Kit, Vec3 } from '@/sim/ventilator/bedside/kit'

const _LINEN = { color: 0xeaf1f4, roughness: 0.98 }
const _TRIM = { color: 0x557d8a, roughness: 0.45 }

export function buildBed(kit: Kit, parent: Object3D): void {
  kit.roundedBox([0.96, 0.09, 2.06], [0, 0.448, 0], 0.026, _TRIM, parent)
  kit.roundedBox([0.88, 0.12, 1.04], [0, 0.56, 0.509], 0.045, _LINEN, parent)
  for (const x of [-0.42, 0.42]) {
    kit.roundedBox([0.071, 0.064, 1.94], [x, 0.11, 0], 0.015, chrome, parent)
    for (const z of [-0.92, 0.92]) {
      kit.roundedBox([0.052, 0.32, 0.065], [x, 0.255, z], 0.012, chrome, parent)
      buildCaster(kit, parent, [x, 0, z], x * 1.8)
      kit.roundedBox([0.045, 0.013, 0.066], [x, 0.076, z + 0.046], 0.006, teal, parent)
    }
    _rail(kit, parent, x < 0 ? -1 : 1)
  }
  for (const sign of [-1, 1]) {
    const z = 1.057 * sign
    kit.roundedBox([0.954, 0.373, 0.066], [0, 0.625, z], 0.032, shell, parent)
    kit.roundedBox([0.797, 0.224, 0.022], [0, 0.617, z + sign * 0.033], 0.01, seam, parent)
    kit.roundedBox([0.775, 0.203, 0.023], [0, 0.617, z + sign * 0.035], 0.011, _TRIM, parent)
    kit.roundedBox([0.356, 0.091, 0.027], [0, 0.615, z + sign * 0.047], 0.012, rubber, parent)
    for (let i = -2; i <= 2; i++)
      kit.roundedBox(
        [0.048, 0.047, 0.01],
        [i * 0.064, 0.616, z + sign * 0.062],
        0.005,
        i === 0 ? teal : shell,
        parent
      )
    for (const x of [-0.313, 0.313]) {
      kit.tube(
        [
          [x - 0.108, 0.785, z],
          [x - 0.095, 0.856, z],
          [x - 0.065, 0.867, z],
          [x + 0.065, 0.867, z],
          [x + 0.095, 0.856, z],
          [x + 0.108, 0.785, z]
        ],
        0.018,
        shell,
        parent
      )
    }
  }
  _blanket(kit, parent)
}

function _rail(kit: Kit, parent: Object3D, side: number): void {
  const x = side * 0.474
  for (const z of [-0.39, 0.51]) {
    const h = z < 0 ? 0.81 : 0.72
    kit.roundedBox([0.041, 0.164, 0.764], [x, h - 0.115, z], 0.019, shell, parent)
    kit.roundedBox([0.042, 0.043, 0.755], [x, h - 0.054, z], 0.02, _TRIM, parent)
    for (const dz of [-0.314, 0.314]) {
      kit.cylinder(0.016, h - 0.4, [x, (h + 0.426) / 2, z + dz], chrome, parent)
      kit.roundedBox([0.063, 0.064, 0.105], [x, 0.46, z + dz], 0.013, seam, parent)
    }
    kit.roundedBox([0.041, 0.042, 0.71], [x, h + 0.023, z], 0.02, shell, parent)
    kit.cylinder(0.0216, 0.42, [x, h + 0.023, z], teal, parent).rotation.x = Math.PI / 2
  }
}

/** 膝・足先のふくらみと、ベッドの縁から落ちる裾。折り返しも同じ面に沿わせる。 */
function _drape(u: number, v: number): Vec3 {
  const edge = Math.abs(u)
  const z = 0.033 + v * 0.965 + 0.016 * Math.sin(4 * u + v * 4)
  const x = u * 0.485 - Math.sign(u) * 0.074 * Math.pow(edge, 8)
  const ends = Math.pow(v, 12)
  const fall = 0.159 * Math.pow(edge, 6) + 0.082 * ends
  const ridge = Math.exp(-((Math.abs(x) - 0.102) ** 2) / 0.009)
  const feet = 0.071 * Math.exp(-((z - 0.872) ** 2) / 0.011)
  const knees = 0.031 * Math.exp(-((z - 0.361) ** 2) / 0.038)
  const ripple =
    0.005 * Math.sin(19 * u + 7 * v) +
    0.004 * Math.cos(37 * u - 3 * v) +
    0.003 * Math.sin(29 * v + 5 * u)
  return [x, 0.759 + ridge * (feet + knees) + ripple - fall, z]
}

function _blanket(kit: Kit, parent: Object3D): void {
  const strips = [
    { start: 0, end: 1, lift: 0, color: 0xdba782 },
    { start: -0.047, end: 0.083, lift: 0.011, color: 0xf9f5e8 },
    { start: 0.109, end: 0.137, lift: 0.002, color: 0xffebcd },
    { start: 0.145, end: 0.153, lift: 0.002, color: 0xffebcd }
  ]
  for (const { start, end, lift, color } of strips) {
    const geo = new PlaneGeometry(1, 1, 72, Math.max(3, Math.ceil((end - start) * 60)))
    const pos = geo.getAttribute('position')
    for (let i = 0; i < pos.count; i++) {
      const t = 0.5 - pos.getY(i)
      const [x, y, z] = _drape(pos.getX(i) * 2, start + t * (end - start))
      const roll = lift > 0.01 ? 0.016 * Math.sqrt(4 * t * (1 - t)) : 0
      pos.setXYZ(i, x, y + lift + roll, z)
    }
    geo.computeVertexNormals()
    const mat = kit.ownMaterial({ color, roughness: 1 })
    mat.side = DoubleSide
    kit.mesh(geo, mat, parent)
  }
  for (const v of [-0.047, 0.083]) {
    const path = Array.from({ length: 41 }, (_, i): Vec3 => {
      const [x, y, z] = _drape(i / 20 - 1, v)
      return [x, y + 0.01, z]
    })
    kit.tube(path, 0.008, _LINEN, parent)
  }
}
