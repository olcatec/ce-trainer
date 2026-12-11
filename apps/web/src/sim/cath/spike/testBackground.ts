/**
 * 測定用の仮の背景(計画の手順 1)。本物の解剖ではない。閉じたメッシュ(肋骨の輪・脊椎・体幹・胸腔・肝臓)を、
 * 本番で見込む三角形の数(約 6 万)に合わせて作る。BodyParts3D から作る背景(tools/cath-anatomy)ができたら消す。
 * 心臓の影は別(heartShape.ts。拍動で動かす)
 */
import { CylinderGeometry, SphereGeometry, TorusGeometry, type Mesh, type Scene } from 'three'
import { createThicknessMesh } from '../xray/backgroundLayer'

/** 胸腔(肺)は空気なので、体幹の厚みからこの割合を引く。心臓の影は同じ割合を足し戻す */
export const AIR_FRACTION = 0.82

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
  // 体幹(軟部)から、胸腔(空気)を引く
  const torso = createThicknessMesh(new SphereGeometry(1, 48, 32), 'soft', reference)
  torso.scale.set(155, 108, 270)
  meshes.push(torso)
  const cavity = createThicknessMesh(
    new SphereGeometry(1, 48, 32),
    'soft',
    reference,
    -AIR_FRACTION
  )
  cavity.scale.set(125, 82, 150)
  cavity.position.set(0, 0, 40)
  meshes.push(cavity)
  // 横隔膜の下(肝臓の側)は空気が無い: 胸腔の下の部分を足し戻す
  const liver = createThicknessMesh(new SphereGeometry(1, 48, 32), 'soft', reference, AIR_FRACTION)
  liver.scale.set(118, 76, 70)
  liver.position.set(-25, 0, -95)
  meshes.push(liver)
  let triangles = 0
  for (const mesh of meshes) {
    mesh.updateMatrixWorld()
    scene.add(mesh)
    const index = mesh.geometry.index
    triangles += (index ? index.count : mesh.geometry.getAttribute('position').count) / 3
  }
  return triangles
}
