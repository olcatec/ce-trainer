import { CatmullRomCurve3, TubeGeometry, Vector3, type Object3D } from 'three'
import type { Kit, Look, Vec3 } from '@/sim/ventilator/bedside/kit'

/** 1 本のメッシュで蛇腹を作り、両端は差し込み口の滑らかな継手にする。 */
export function buildHose(
  kit: Kit,
  parent: Object3D,
  points: Vec3[],
  radius: number,
  look: Look
): void {
  const curve = new CatmullRomCurve3(points.map(point => new Vector3(...point)))
  const length = curve.getLength()
  const ribs = Math.max(1, Math.round(length / 0.0065))
  const steps = kit.lite ? 3 : 5
  const rings = ribs * steps
  const sides = kit.lite ? 8 : 12
  const shape = new TubeGeometry(curve, rings, radius, sides, false)
  const position = shape.getAttribute('position')
  const center = new Vector3()
  const vertex = new Vector3()
  for (let ring = 0; ring <= rings; ring++) {
    const u = ring / rings
    curve.getPointAt(u, center)
    const fade = Math.min(1, (Math.min(u, 1 - u) * length) / 0.027)
    const wave = (1 + Math.cos((ring * Math.PI * 2) / steps)) * 0.5
    const scale = 1 + 0.125 * (wave * wave * fade + 1 - fade)
    for (let side = 0; side <= sides; side++) {
      const i = ring * (sides + 1) + side
      vertex.fromBufferAttribute(position, i).lerp(center, 1 - scale)
      position.setXYZ(i, vertex.x, vertex.y, vertex.z)
    }
  }
  shape.computeVertexNormals()
  const normal = shape.getAttribute('normal')
  const seam = new Vector3()
  for (let ring = 0; ring <= rings; ring++) {
    const first = ring * (sides + 1)
    const last = first + sides
    seam
      .fromBufferAttribute(normal, first)
      .add(vertex.fromBufferAttribute(normal, last))
      .normalize()
    normal.setXYZ(first, seam.x, seam.y, seam.z)
    normal.setXYZ(last, seam.x, seam.y, seam.z)
  }
  kit.mesh(shape, look, parent).receiveShadow = true
  if (length < 0.1) return
  // 両端の硬い継手は管の接線に沿わせる。
  for (const u of [0, 1]) {
    const end = curve.getPointAt(u)
    const axis = curve.getTangentAt(u).multiplyScalar(u === 0 ? 1 : -1)
    const cuff = kit.cylinder(
      radius * 1.26,
      0.028,
      end.clone().addScaledVector(axis, 0.011).toArray(),
      { color: 0xd3e0e4, roughness: 0.28 },
      parent,
      radius * 1.19
    )
    cuff.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), axis)
    const ridge = kit.torus(
      radius * 1.2,
      0.0014,
      end.addScaledVector(axis, 0.022).toArray(),
      { color: 0x92acb8, roughness: 0.32 },
      parent
    )
    ridge.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), axis)
  }
}
