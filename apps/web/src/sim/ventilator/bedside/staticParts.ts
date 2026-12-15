import { Mesh, MeshStandardMaterial, Matrix4, type Group } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Kit } from '@/sim/ventilator/bedside/kit'

/** 固定部品だけを材質ごとにまとめる。画面、透明部品、動く人形は個別に描く。 */
export function joinStatic(kit: Kit, root: Group): void {
  root.updateWorldMatrix(true, true)
  const inverse = new Matrix4().copy(root.matrixWorld).invert()
  const groups = new Map<MeshStandardMaterial, Mesh[]>()
  root.traverse(object => {
    if (!(object instanceof Mesh) || !(object.material instanceof MeshStandardMaterial)) return
    if (object.material.transparent) return
    object.castShadow = true
    object.receiveShadow = true
    const group = groups.get(object.material) ?? []
    group.push(object)
    groups.set(object.material, group)
  })
  for (const [material, meshes] of groups) {
    if (meshes.length < 2) continue
    const geometries = meshes.map(mesh => {
      const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone()
      return geometry.applyMatrix4(new Matrix4().multiplyMatrices(inverse, mesh.matrixWorld))
    })
    const combined = mergeGeometries(geometries)
    for (const part of geometries) part.dispose()
    if (!combined) continue
    for (const mesh of meshes) {
      mesh.removeFromParent()
      kit.release(mesh.geometry)
    }
    const batch = kit.mesh(combined, material, root)
    batch.castShadow = true
    batch.receiveShadow = true
  }
}
