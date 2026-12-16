import { DoubleSide, PlaneGeometry, SphereGeometry, type Object3D } from 'three'
import type { Kit, Vec3 } from '@/sim/ventilator/bedside/kit'

/** クッションを頬に沿わせ、ストラップをマスクの両端から耳の上下へ回す。 */
export function buildMask(kit: Kit, head: Object3D, at: Vec3, scale: Vec3): void {
  const point = (u: number, v: number, lift: number): Vec3 => {
    const x = scale[0] * u * (scale[0] < 0.06 ? 0.905 + 0.24 * v : 1)
    const z = at[2] + v * scale[2]
    const y = 0.099 - 8.9 * x * x - 3.2 * z * z - 8 * Math.max(0, z - 0.057) ** 2
    return [x, y + lift, z]
  }
  const dome = new SphereGeometry(
    1,
    kit.lite ? 20 : 44,
    kit.lite ? 10 : 22,
    0,
    Math.PI * 2,
    0,
    Math.PI / 2
  )
  const pos = dome.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const depth = pos.getY(i)
    pos.setXYZ(i, ...point(pos.getX(i), pos.getZ(i), depth * (at[1] + scale[1] - 0.096)))
  }
  dome.computeVertexNormals()
  kit.mesh(dome, { color: 0xc6ebf6, roughness: 0.16, opacity: 0.36 }, head)
  const rim = Array.from({ length: 49 }, (_, i) => {
    const a = (Math.PI * i) / 24
    return point(Math.sin(a), Math.cos(a), 0.001)
  })
  kit.tube(rim, 0.0049, { color: 0xcbd9da, roughness: 0.4, opacity: 0.84 }, head)
  for (const side of [-1, 1]) {
    for (const top of [-1, 1]) {
      const anchor = point(side * 0.91, top * 0.415, 0.005)
      const z = top === 1 ? 0.044 : -0.038
      const belt = new PlaneGeometry(1, 1, kit.lite ? 18 : 36, 2)
      const p = belt.getAttribute('position')
      for (let i = 0; i < p.count; i++) {
        const t = p.getX(i) + 0.5
        const a = Math.atan2(Math.abs(anchor[0]) / 0.082, anchor[1] / 0.103)
        const angle = a + (Math.PI - a) * t
        const localZ = anchor[2] + (z - anchor[2]) * Math.min(3 * t, 1) + p.getY(i) * 0.014
        const r = Math.sqrt(Math.max(0.5, 1 - (localZ / 0.139) ** 2))
        const k = Math.min(1, t * 6)
        const x = anchor[0] * (1 - k) + side * 0.082 * r * Math.sin(angle) * k
        const y = anchor[1] * (1 - k) + 0.109 * r * Math.cos(angle) * k
        p.setXYZ(i, x, y, localZ)
      }
      belt.computeVertexNormals()
      const strap = kit.ownMaterial({ color: 0x394c67, surface: 'linen' })
      strap.side = DoubleSide
      kit.mesh(belt, strap, head)
      const clip = kit.roundedBox([0.017, 0.01, 0.016], anchor, 0.003, { color: 0x58b2c3 }, head)
      clip.rotation.z = -side * 0.49
    }
  }
}
