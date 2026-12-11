/**
 * BodyParts3D から作った骨の素材(tools/cath-anatomy が書く glb)を読み、厚みの層にする。
 *
 * 透視で椎体が「ふちだけ濃い箱」に見え、椎弓根が輪に見えるのは、皮質骨(外の殻)が濃く、中の海綿骨が薄いから。
 * そこで、外の面(皮質の外)を重み 1 で足し、内の面(海綿骨。皮質の厚みだけ内側)を重み −(1 − 海綿骨の濃さ)で引いて、殻にする。
 * 出典の表示: BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International
 */
import type { BufferGeometry, Mesh, Scene } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createThicknessMesh } from '../xray/backgroundLayer'

export interface BoneAsset {
  outer: BufferGeometry
  inner: BufferGeometry
}

/** glb を読む(外の面 outer と内の面 inner の 2 つのメッシュ) */
export async function loadBoneAsset(url: string): Promise<BoneAsset> {
  const gltf = await new GLTFLoader().loadAsync(url)
  const find = (name: string) => {
    const mesh = gltf.scene.getObjectByName(name) as Mesh | undefined
    if (!mesh?.geometry) throw new Error(`骨の素材に ${name} がありません`)
    return mesh.geometry
  }
  return { outer: find('outer'), inner: find('inner') }
}

/** 骨を場面に足す。cancellous は海綿骨の濃さ(皮質骨に対する割合)。三角形の数を返す */
export function addBone(
  scene: Scene,
  asset: BoneAsset,
  reference: number,
  cancellous: number
): number {
  const outer = createThicknessMesh(asset.outer, 'bone', reference, 1)
  const inner = createThicknessMesh(asset.inner, 'bone', reference, -(1 - cancellous))
  scene.add(outer, inner)
  const index = asset.outer.index
  return (index ? index.count : asset.outer.getAttribute('position').count) / 3
}
