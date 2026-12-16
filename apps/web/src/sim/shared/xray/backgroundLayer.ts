/**
 * 背景(骨・軟部など)の層。閉じたメッシュを、表の面は引き・裏の面は足して、X 線が通る長さを出す。
 * 奥行きは「線源からの距離 − 基準(線源–アイソセンター)」にして値を小さく保つ(半精度でも 0.1 mm 台の精度)。
 * メッシュが閉じていないと負の厚みや筋が出るので、素材を作るときに確かめる(tools/cath-anatomy の予定)
 */
import {
  AddEquation,
  CustomBlending,
  DoubleSide,
  Mesh,
  OneFactor,
  ShaderMaterial,
  type BufferGeometry
} from 'three'
import { CHANNEL, type ChannelName } from './params'

const _VERTEX = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const _FRAGMENT = /* glsl */ `
uniform vec4 uChannel;
uniform float uReference;
varying vec3 vWorld;
void main() {
  float along = length(vWorld - cameraPosition) - uReference;
  gl_FragColor = uChannel * (gl_FrontFacing ? -along : along);
}
`

/**
 * weight は、通る長さに掛ける重み。負の値で引ける(例: 体幹から、空気の入った胸腔を引く)。
 * 足し引きした結果は、透過を計算する段で 0 以上に切る
 */
export function createThicknessMaterial(
  channel: ChannelName,
  reference: number,
  weight = 1
): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: _VERTEX,
    fragmentShader: _FRAGMENT,
    uniforms: {
      uChannel: { value: CHANNEL[channel].map(value => value * weight) },
      uReference: { value: reference }
    },
    side: DoubleSide,
    depthTest: false,
    depthWrite: false,
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: OneFactor
  })
}

/** 閉じたメッシュを、厚みを足す材料で包む */
export function createThicknessMesh(
  geometry: BufferGeometry,
  channel: ChannelName,
  reference: number,
  weight = 1
): Mesh {
  const mesh = new Mesh(geometry, createThicknessMaterial(channel, reference, weight))
  mesh.frustumCulled = false
  return mesh
}
