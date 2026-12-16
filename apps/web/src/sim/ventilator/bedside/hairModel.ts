import { PlaneGeometry, type Object3D } from 'three'
import type { Kit } from '@/sim/ventilator/bedside/kit'

/** 分け目から左右へ流す毛束。額の汗や耳にかからないよう、生え際を頭の曲面に沿わせる。 */
export function buildHair(kit: Kit, head: Object3D): void {
  const hair = { color: 0x48312a, roughness: 0.8 }
  const geo = new PlaneGeometry(1, 1, 120, 28)
  const pos = geo.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) * Math.PI * 2
    const v = 0.5 - pos.getY(i)
    const face = Math.cos(u)
    const hairline =
      1.52 - 0.82 * Math.tanh(face * 1.75) + 0.14 * Math.sin(3 * u) * Math.max(0, face)
    const part = (u + Math.sin(u - 0.36) * 0.35 * (1 - v)) * 18
    const angle = v * (hairline + 0.029 * Math.sin(part))
    const radius = 0.113 + 0.002 * Math.sin(part) * v + 0.006 * (1 - v) - 0.009 * v ** 18
    const ring = radius * Math.sin(angle)
    pos.setXYZ(i, ring * Math.sin(u), ring * face, -radius * Math.cos(angle) * 1.05)
  }
  geo.computeVertexNormals()
  kit.mesh(geo, hair, head)
  for (const side of [-1, 1]) {
    const lock = kit.sphere(1, [side * 0.091, 0.034, -0.038], hair, head, [0.013, 0.015, 0.045])
    lock.rotation.y = side * 0.23
  }
  for (let i = 0; i < 4; i++) {
    const lock = kit.sphere(
      1,
      [-0.03 - i * 0.011, 0.054 - i * 0.007, -0.085 - i * 0.001],
      i % 2 ? hair : { color: 0x51392e },
      head,
      [0.062, 0.023, 0.022]
    )
    lock.rotation.y = 0.34
    lock.rotation.z = 0.36
  }
}
