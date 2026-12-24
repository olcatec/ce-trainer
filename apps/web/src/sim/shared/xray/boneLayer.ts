/**
 * BodyParts3D から作った骨の素材(tools/cath-anatomy が書く glb)を読み、厚みの層にする。
 *
 * 透視で椎体が「ふちだけ濃い箱」に見え、椎弓根が輪に見えるのは、皮質骨(外の殻)が濃く、中の海綿骨が薄いから。
 * そこで、外の面(皮質の外)を重み 1 で足し、内の面(海綿骨。皮質の厚みだけ内側)を重み −(1 − 海綿骨の濃さ)で引いて、殻にする。
 * 出典の表示: BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International
 */
import type { BufferGeometry, Mesh, Scene } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createThicknessMesh } from './backgroundLayer'

export interface BoneAsset {
  outer: BufferGeometry
  /** 骨の内の面(空気などの素材には無い) */
  inner: BufferGeometry | null
}

/** glb を読む(外の面 outer と、骨なら内の面 inner) */
export async function loadBoneAsset(url: string): Promise<BoneAsset> {
  const gltf = await new GLTFLoader().loadAsync(url)
  const find = (name: string) =>
    (gltf.scene.getObjectByName(name) as Mesh | undefined)?.geometry ?? null
  const outer = find('outer')
  if (!outer) throw new Error('素材に outer がありません')
  return { outer, inner: find('inner') }
}

/** 皮質の重みと、それに対する海綿骨の比で骨を描く。外面の三角形の数を返す。 */
export function addBone(
  scene: Scene,
  asset: BoneAsset,
  reference: number,
  cancellous: number,
  cortex = 1
): number {
  if (!asset.inner) throw new Error('骨の素材に inner がありません')
  const outer = createThicknessMesh(asset.outer, 'bone', reference, cortex)
  const inner = createThicknessMesh(asset.inner, 'bone', reference, -cortex * (1 - cancellous))
  scene.add(outer, inner)
  const index = asset.outer.index
  return (index ? index.count : asset.outer.getAttribute('position').count) / 3
}
