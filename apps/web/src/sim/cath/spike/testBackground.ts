/**
 * 測定用の仮の背景(計画の手順 1)。本物の解剖ではない。閉じたメッシュ(肋骨の輪・脊椎・体幹・心臓の影)を、
 * 本番で見込む三角形の数(約 6 万)に合わせて作る。BodyParts3D から作る背景(tools/cath-anatomy)ができたら消す
 */
import { CylinderGeometry, SphereGeometry, TorusGeometry, type Mesh, type Scene } from 'three'
import { createThicknessMesh } from '../xray/backgroundLayer'

export function addTestBackground(scene: Scene, reference: number): number {
  const meshes: Mesh[] = []
  // 肋骨: 楕円の輪を、前が下がる向きに傾けて並べる
  for (let i = 0; i < 11; i++) {
    const rib = createThicknessMesh(new TorusGeometry(118, 5, 12, 220), 'bone', reference)
    rib.scale.set(1, 0.72, 1)
    rib.rotation.x = -0.35
    rib.position.set(0, 10, 130 - i * 26)
    meshes.push(rib)
  }
  // 脊椎: 背中側に円柱を積む
  for (let i = 0; i < 12; i++) {
    const body = createThicknessMesh(new CylinderGeometry(17, 17, 21, 32, 1), 'bone', reference)
    body.rotation.x = Math.PI / 2
    body.position.set(0, 78, 140 - i * 25)
    meshes.push(body)
  }
  // 体幹と心臓の影(軟部)
  const torso = createThicknessMesh(new SphereGeometry(1, 48, 32), 'soft', reference)
  torso.scale.set(155, 108, 270)
  meshes.push(torso)
  const heart = createThicknessMesh(new SphereGeometry(1, 48, 32), 'soft', reference)
  heart.scale.set(50, 46, 60)
  meshes.push(heart)
  let triangles = 0
  for (const mesh of meshes) {
    mesh.updateMatrixWorld()
    scene.add(mesh)
    const index = mesh.geometry.index
    triangles += (index ? index.count : mesh.geometry.getAttribute('position').count) / 3
  }
  return triangles
}
