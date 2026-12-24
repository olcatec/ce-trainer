/** 心膜が囲む軟部の投影。心臓と肺の境界をなじませ、冠動脈や骨の解像度は変えない。 */
import {
  AddEquation,
  BufferAttribute,
  DoubleSide,
  Mesh,
  OneFactor,
  CustomBlending,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  type BufferGeometry,
  type PerspectiveCamera,
  type WebGLRenderer
} from 'three'
import { quietInspiration } from '@/sim/cath/anatomy/lungBreath'
import type { HeartFrame } from '@/sim/cath/core'
import { createHeartBasis } from '@/sim/cath/spike/heartBasis'
import { createPassMaterial, createTarget, PassRunner } from '@/sim/shared/xray/passes'
import {
  TISSUE_BLUR,
  HEART_VERTEX,
  HEART_FRAGMENT,
  COMPOSITE_FRAGMENT
} from '@/sim/cath/xray/shaders/heart.glsl'

const _SIZE = 256
const _add = {
  blending: CustomBlending,
  blendEquation: AddEquation,
  blendSrc: OneFactor,
  blendDst: OneFactor,
  depthTest: false,
  depthWrite: false
} as const

/** 心臓の長軸を基準にした拡張末期の座標(mm)。拍動で動く頂点に固定し、画面や角度には固定しない。 */
function _local(base: Float32Array, frame: HeartFrame) {
  const basis = createHeartBasis(frame)
  const coords = new Float32Array(base.length)
  for (let i = 0; i < base.length; i += 3) {
    const { h, psi, distance } = basis.toLocal([base[i]!, base[i + 1]!, base[i + 2]!])
    const rad = (psi * Math.PI) / 180
    coords.set([Math.cos(rad) * distance, Math.sin(rad) * distance, h * basis.length], i)
  }
  return new BufferAttribute(coords, 3)
}

/** 胸腔の空気が占める厚さと、呼吸に付いて動く肺野のむら。心臓と同じ描画先の別チャンネル。 */
export function createLungShadow(geometry: BufferGeometry, reference: number) {
  const positions = geometry.getAttribute('position')
  geometry.setAttribute('restMm', new BufferAttribute(new Float32Array(positions.array), 3))
  const material = new ShaderMaterial({
    ..._add,
    side: DoubleSide,
    vertexShader: HEART_VERTEX,
    fragmentShader: HEART_FRAGMENT,
    defines: { LUNG: 1 },
    uniforms: { uReference: { value: reference } }
  })
  const lung = new Mesh(geometry, material)
  lung.frustumCulled = false
  return lung
}

export function createHeartShadow(
  geometry: BufferGeometry,
  base: Float32Array,
  frame: HeartFrame,
  reference: number,
  airFraction: number
) {
  geometry.setAttribute('restMm', _local(base, frame))
  const projection = new Scene()
  const tissue = new ShaderMaterial({
    ..._add,
    side: DoubleSide,
    vertexShader: HEART_VERTEX,
    fragmentShader: HEART_FRAGMENT,
    uniforms: {
      uReference: { value: reference },
      uLength: { value: createHeartBasis(frame).length }
    }
  })
  const heart = new Mesh(geometry, tissue)
  heart.frustumCulled = false
  projection.add(heart)

  const raw = createTarget(_SIZE)
  const temp = createTarget(_SIZE)
  const soft = createTarget(_SIZE)
  const passes = new PassRunner()
  const blur = createPassMaterial(TISSUE_BLUR, {
    uMap: { value: raw.texture },
    uStep: { value: [0, 0] }
  })
  const composite = new ShaderMaterial({
    ..._add,
    uniforms: {
      uRaw: { value: raw.texture },
      uSoft: { value: soft.texture },
      uAir: { value: airFraction },
      uInspiration: { value: 0 }
    },
    vertexShader:
      'varying vec2 coord; void main(){coord=uv;gl_Position=vec4(position.xy,0.0,1.0);}',
    fragmentShader: COMPOSITE_FRAGMENT
  })
  const mesh = new Mesh(new PlaneGeometry(2, 2), composite)
  mesh.frustumCulled = false
  return {
    mesh,
    projection,
    breathe(diaphragmMm: number) {
      composite.uniforms.uInspiration!.value = quietInspiration(diaphragmMm)
    },
    prepare(renderer: WebGLRenderer, camera: PerspectiveCamera) {
      const previous = renderer.getRenderTarget()
      renderer.setRenderTarget(raw)
      renderer.setClearColor(0x000000, 0)
      renderer.clear()
      renderer.render(projection, camera)
      blur.uniforms.uMap!.value = raw.texture
      blur.uniforms.uStep!.value = [1 / _SIZE, 0]
      passes.run(renderer, blur, temp)
      blur.uniforms.uMap!.value = temp.texture
      blur.uniforms.uStep!.value = [0, 1 / _SIZE]
      passes.run(renderer, blur, soft)
      renderer.setRenderTarget(previous)
    },
    dispose() {
      for (const item of [raw, temp, soft, tissue, blur, composite, mesh.geometry, passes])
        item.dispose()
    }
  }
}
