import { Float32BufferAttribute, PlaneGeometry, type Object3D } from 'three'
import type { Kit, Vec3 } from '@/sim/ventilator/bedside/kit'

/** 狭い接地面には、影地図の解像度に依存しない柔らかい楕円の陰を重ねる。 */
export function contactShadow(
  kit: Kit,
  parent: Object3D,
  at: Vec3,
  width: number,
  length: number,
  opacity: number,
  vertical = false
): void {
  const geo = new PlaneGeometry(width, length, 14, 14)
  const uv = geo.getAttribute('uv')
  const colors = []
  for (let i = 0; i < uv.count; i++) {
    const r = Math.hypot(2 * uv.getX(i) - 1, 2 * uv.getY(i) - 1)
    colors.push(1, 1, 1, Math.max(0, 1 - r * r) ** 3)
  }
  geo.setAttribute('color', new Float32BufferAttribute(colors, 4))
  const mat = kit.material({ color: 0x182534, opacity })
  mat.vertexColors = true
  const mesh = kit.mesh(geo, mat, parent)
  mesh.position.set(...at)
  if (!vertical) mesh.rotation.x = -Math.PI / 2
  mesh.raycast = () => {}
}
