import { Float32BufferAttribute, SphereGeometry, type Mesh, type Object3D } from 'three'
import type { Kit, Look, Vec3 } from '@/sim/ventilator/bedside/kit'

function _width(z: number): number {
  return (0.165 + 0.044 * Math.exp(-((z + 0.58) ** 2) / 0.14)) * Math.sqrt(1 + z * z)
}

function _height(x: number, z: number): number {
  const folds = 0.0025 * Math.sin(118 * x + 3 * z) + 0.002 * Math.cos(65 * x - 8 * z)
  const placket = 0.004 * Math.exp(-(x * x) / 0.00024)
  return 0.106 + folds + placket
}

function _point(x: number, z: number): Vec3 {
  const front = Math.sqrt(Math.max(0, 1 - z * z - (x / _width(z)) ** 2))
  return [x, 0.075 + front * _height(x, z), z * 0.304 - 0.28]
}

/** 襟や前立ても同じ胸腹部の変形を受けるよう、各頂点に二つの変位を用意する。 */
function _breathe(mesh: Mesh): void {
  const geo = mesh.geometry
  const p = geo.getAttribute('position')
  const chest = new Float32Array(p.count * 3)
  const abdomen = new Float32Array(p.count * 3)
  for (let i = 0; i < p.count; i++) {
    const z = (mesh.position.z + p.getZ(i) + 0.28) / 0.304
    const front = Math.max(0, (p.getY(i) + mesh.position.y - 0.075) / 0.106) ** 2
    chest[i * 3 + 1] = 0.022 * front * Math.exp(-((z + 0.25) ** 2) / 0.16)
    abdomen[i * 3 + 1] = 0.03 * front * Math.exp(-((z - 0.47) ** 2) / 0.16)
  }
  geo.morphTargetsRelative = true
  geo.morphAttributes.position = [
    new Float32BufferAttribute(chest, 3),
    new Float32BufferAttribute(abdomen, 3)
  ]
  mesh.updateMorphTargets()
}

export function buildGown(kit: Kit, parent: Object3D, look: Look): Mesh[] {
  const geometry = new SphereGeometry(1, 84, 52)
  const pos = geometry.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i)
    const x = pos.getX(i) * _width(z)
    pos.setXYZ(i, x, pos.getY(i) * _height(x, z), z * 0.304)
  }
  geometry.computeVertexNormals()
  const body = kit.mesh(geometry, look, parent)
  body.position.set(0, 0.075, -0.28)
  const pieces = [body]
  const binding = { color: 0x537b98, roughness: 0.9 }
  for (const side of [-1, 1]) {
    pieces.push(
      kit.tube(
        [
          _point(0, -0.58),
          _point(0.045 * side, -0.795),
          _point(0.068 * side, -0.925),
          _point(0.046 * side, -0.98)
        ],
        0.008,
        binding,
        parent
      )
    )
  }
  const seam = Array.from({ length: 30 }, (_, i) => _point(-0.015, i * 0.047 - 0.63))
  pieces.push(kit.tube(seam, 0.0025, binding, parent))
  for (const z of [-0.45, -0.15, 0.15, 0.45, 0.75]) {
    pieces.push(kit.sphere(0.0064, _point(0, z), { color: 0xe8f0f3 }, parent, [1, 0.64, 1]))
  }
  pieces.forEach(_breathe)
  return pieces
}
