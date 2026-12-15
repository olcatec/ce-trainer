import type { Object3D } from 'three'
import type { Kit, Vec3 } from '@/sim/ventilator/bedside/kit'

/** クッションを頬に沿わせ、ストラップをマスクの両端から耳の上下へ回す。 */
export function buildMask(kit: Kit, head: Object3D, at: Vec3, scale: Vec3): void {
  const point = (u: number, v: number, lift: number): Vec3 => {
    const x = scale[0] * u
    const z = at[2] + v * scale[2]
    const y = Math.sqrt(Math.max(0.002, 0.107 ** 2 - x * x - z * z))
    return [x, y + lift, z]
  }
  const dome = kit.domeGeometry()
  const pos = dome.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const depth = pos.getY(i)
    pos.setXYZ(i, ...point(pos.getX(i), pos.getZ(i), depth * (at[1] + scale[1] - 0.102)))
  }
  dome.computeVertexNormals()
  kit.mesh(dome, { color: 0xc6ebf6, roughness: 0.16, opacity: 0.36 }, head)
  const rim = Array.from({ length: 49 }, (_, i) => {
    const a = (Math.PI * i) / 24
    return point(Math.sin(a), Math.cos(a), 0.001)
  })
  kit.tube(rim, 0.0058, { color: 0xbad2de, roughness: 0.4, opacity: 0.84 }, head)
  for (const side of [-1, 1]) {
    for (const top of [-1, 1]) {
      const anchor = point(side * 0.91, top * 0.415, 0.005)
      const z = top === 1 ? 0.044 : -0.038
      const line: Vec3[] = [anchor]
      for (let i = 1; i <= 16; i++) {
        const t = i / 16
        const a = Math.asin(Math.min(0.92, Math.abs(anchor[0]) / 0.105))
        const angle = a + (Math.PI - a) * t
        const localZ = anchor[2] + (z - anchor[2]) * Math.min(t * 2.1, 1)
        const r = Math.sqrt(0.113 ** 2 - localZ ** 2)
        line.push([side * r * Math.sin(angle), r * Math.cos(angle), localZ])
      }
      kit.tube(line, 0.0058, { color: 0x394c67 }, head)
      const clip = kit.roundedBox([0.017, 0.01, 0.016], anchor, 0.003, { color: 0x58b2c3 }, head)
      clip.rotation.z = -side * 0.49
    }
  }
}
