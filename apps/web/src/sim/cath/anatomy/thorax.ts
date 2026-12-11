/**
 * 胸部の背景: BodyParts3D の骨(胸椎・肋骨・胸骨・鎖骨・肩甲骨)と気管、胸郭に合わせた体幹(軟部)、
 * 胸腔の表から作る肺(空気)。肺は心臓の影に合わせて作り直す(lungs.ts)。
 * 出典の表示: BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International
 */
import { SphereGeometry, type Mesh, type Scene, type ShaderMaterial } from 'three'
import airwayUrl from '../assets/airway.glb?url'
import cavityData from '../assets/cavity.json'
import ribsUrl from '../assets/ribs.glb?url'
import shoulderUrl from '../assets/shoulder.glb?url'
import spineUrl from '../assets/spine.glb?url'
import spineInfo from '../assets/spine.json'
import { createThicknessMesh } from '../xray/backgroundLayer'
import { addBone, loadBoneAsset } from './boneLayer'
import { buildLungGeometry, heartColumns, type Cavity } from './lungs'

/** 肺の空気の割合(肺の密度は軟部の 2 割ほど)。心臓の影は、同じ割合を足し戻す */
export const AIR_FRACTION = 0.82
/** 胸郭の外の、胸壁の軟部の厚み(mm): 横・前後・上下 */
const _BODY_WALL_MM = [18, 25, 0]

const _cavity = cavityData as unknown as Cavity & { ribBounds: [number, number][] }

export interface Thorax {
  triangles: number
  /** 心臓の影の頂点(拡張末期)から、肺を作り直す */
  rebuildLungs(heartVertices: Float32Array): void
}

export async function addThorax(scene: Scene, reference: number): Promise<Thorax> {
  const [spine, ribs, shoulder, airway] = await Promise.all(
    [spineUrl, ribsUrl, shoulderUrl, airwayUrl].map(loadBoneAsset)
  )
  const cancellous = spineInfo.bone.cancellous
  let triangles = 0
  for (const bone of [spine!, ribs!, shoulder!])
    triangles += addBone(scene, bone, reference, cancellous)
  // 気管の空気
  scene.add(createThicknessMesh(airway!.outer, 'soft', reference, -1))
  // 体幹(軟部): 胸郭の外まわりに合わせた楕円体
  const torso = createThicknessMesh(new SphereGeometry(1, 64, 40), 'soft', reference)
  const bounds = _cavity.ribBounds
  torso.scale.set(
    (bounds[0]![1] - bounds[0]![0]) / 2 + _BODY_WALL_MM[0]!,
    (bounds[1]![1] - bounds[1]![0]) / 2 + _BODY_WALL_MM[1]!,
    280
  )
  torso.position.set(
    (bounds[0]![0] + bounds[0]![1]) / 2,
    (bounds[1]![0] + bounds[1]![1]) / 2,
    (bounds[2]![0] + bounds[2]![1]) / 2
  )
  torso.updateMatrixWorld()
  scene.add(torso)
  let lungs: Mesh | null = null
  return {
    triangles: triangles * 2 + 600 + 64 * 40 * 2,
    rebuildLungs(heartVertices) {
      if (lungs) {
        scene.remove(lungs)
        lungs.geometry.dispose()
        ;(lungs.material as ShaderMaterial).dispose()
      }
      const geometry = buildLungGeometry(_cavity, heartColumns(_cavity, heartVertices))
      lungs = createThicknessMesh(geometry, 'soft', reference, -AIR_FRACTION)
      scene.add(lungs)
    }
  }
}
