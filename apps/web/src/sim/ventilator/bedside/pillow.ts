import { Float32BufferAttribute, PlaneGeometry, type Object3D } from 'three'
import type { Kit, Vec3 } from '@/sim/ventilator/bedside/kit'

/** 頭の下を沈ませ、縫い目の両側から中心へひだを寄せる。 */
function _point(u: number, v: number): Vec3 {
  const corner = Math.abs(u * v)
  const x = 0.263 * u * (1 - 0.061 * v * v)
  const z = 0.173 * v * (1 - 0.058 * u * u)
  const edge = Math.max(Math.abs(u), Math.abs(v))
  const swelling = Math.max(0, (1 - u * u) * (1 - v * v))
  const hollow = 0.047 * Math.exp(-(u * u * 4.8 + (v - 0.2) ** 2 * 2.3))
  const wrinkles =
    (Math.sin(22 * u + 13 * v) +
      0.64 * Math.sin(38 * v - 14 * u) +
      0.35 * Math.cos(48 * u + 21 * v)) *
    edge ** 3
  const radius = Math.hypot(u, (v - 0.14) * 0.72)
  const angle = Math.atan2((v - 0.14) * 0.72, u)
  const pinch = Math.sin(angle * 15 + radius * 5) + 0.53 * Math.cos(24 * angle - 3 * radius)
  const gathers = 0.0019 * pinch * Math.exp(-(((radius - 0.49) / 0.26) ** 2))
  const y =
    0.013 + 0.074 * swelling ** 0.38 - hollow + 0.0034 * wrinkles + 0.019 * corner ** 4 + gathers
  return [x, y, -0.741 + z]
}

export function pillow(kit: Kit, b: Object3D): void {
  const geo = new PlaneGeometry(2, 2, kit.lite ? 44 : 96, kit.lite ? 28 : 64)
  const pos = geo.getAttribute('position')
  for (let i = 0; i < pos.count; i++) pos.setXYZ(i, ..._point(pos.getX(i), -pos.getY(i)))
  geo.computeVertexNormals()
  const shade = []
  for (let i = 0; i < pos.count; i++) {
    const r = pos.getX(i) ** 2 + (pos.getZ(i) + 0.716) ** 2
    const v = 1 - 0.87 * Math.exp(-r / 0.015)
    shade.push(v, v, v)
  }
  geo.setAttribute('color', new Float32BufferAttribute(shade, 3))
  const cloth = kit.ownMaterial({ color: 0xf6f4ed, roughness: 1, surface: 'linen' })
  cloth.vertexColors = true
  kit.mesh(geo, cloth, b)
  const path: Vec3[] = []
  for (let i = 0; i <= 96; i++) {
    const phi = (i * Math.PI) / 48
    const u = Math.cos(phi),
      v = Math.sin(phi)
    const r = Math.max(Math.abs(u), Math.abs(v))
    path.push(_point(u / r, v / r))
  }
  kit.tube(path, 0.004, { color: 0xdbdddc }, b)
}
