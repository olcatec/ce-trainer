/**
 * この端末で X 線レンダラーをその場で動かせるかを確かめる。
 * 要るのは WebGL2 と、足し合わせ(加算のブレンド)のできる半精度浮動小数(RGBA16F)の描画先だけ。
 * 32 ビット浮動小数の描画先や EXT_float_blend には頼らない(スマホに無いことが多い)。だめなら、作っておいた動画に切り替える
 */
import {
  AddEquation,
  CustomBlending,
  HalfFloatType,
  Mesh,
  OneFactor,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  WebGLRenderTarget,
  type WebGLRenderer
} from 'three'

export interface Capabilities {
  ok: boolean
  /** 動かせない理由(ok のときは空) */
  reason: string
  webgl2: boolean
  halfFloatTarget: boolean
  /** 加算のブレンドで 1 を超える値が残るか(実際に描いて確かめた) */
  halfFloatBlend: boolean
  /** あれば使う(無くてよい) */
  floatBlend: boolean
  maxTextureSize: number
  /** GPU の名前(取れない端末では空) */
  gpu: string
}

const _VERTEX = 'void main() { gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }'

function _fill(fragment: string, blend: boolean, texture?: WebGLRenderTarget): Scene {
  const material = new ShaderMaterial({
    vertexShader: _VERTEX,
    fragmentShader: fragment,
    uniforms: { uMap: { value: texture?.texture ?? null } },
    depthTest: false,
    depthWrite: false
  })
  if (blend) {
    material.blending = CustomBlending
    material.blendEquation = AddEquation
    material.blendSrc = OneFactor
    material.blendDst = OneFactor
  }
  return new Scene().add(new Mesh(new PlaneGeometry(1, 1), material))
}

/** 0.75 を 2 回足して 1.5 になるか(8 ビットの描画先なら 1.0 で頭打ちになる) */
function _blendWorks(renderer: WebGLRenderer): boolean {
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const half = new WebGLRenderTarget(4, 4, {
    type: HalfFloatType,
    format: RGBAFormat,
    depthBuffer: false
  })
  const bytes = new WebGLRenderTarget(4, 4, { type: UnsignedByteType, depthBuffer: false })
  try {
    const add = _fill('void main() { gl_FragColor = vec4(0.75); }', true)
    const read = _fill(
      'uniform sampler2D uMap; void main() { gl_FragColor = vec4(texture2D(uMap, vec2(0.5)).r / 4.0); }',
      false,
      half
    )
    renderer.autoClear = false
    renderer.setRenderTarget(half)
    renderer.setClearColor(0x000000, 0)
    renderer.clear()
    renderer.render(add, camera)
    renderer.render(add, camera)
    renderer.setRenderTarget(bytes)
    renderer.clear()
    renderer.render(read, camera)
    const pixel = new Uint8Array(4)
    renderer.readRenderTargetPixels(bytes, 1, 1, 1, 1, pixel)
    // 1.5 / 4 = 0.375 → 96 前後
    return Math.abs(pixel[0]! - 96) <= 3
  } catch {
    return false
  } finally {
    renderer.setRenderTarget(null)
    half.dispose()
    bytes.dispose()
  }
}

export function checkCapabilities(renderer: WebGLRenderer): Capabilities {
  const gl = renderer.getContext()
  const webgl2 =
    typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext
  const halfFloatTarget =
    webgl2 &&
    (gl.getExtension('EXT_color_buffer_float') !== null ||
      gl.getExtension('EXT_color_buffer_half_float') !== null)
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  const result: Capabilities = {
    ok: false,
    reason: '',
    webgl2,
    halfFloatTarget,
    halfFloatBlend: false,
    floatBlend: webgl2 && gl.getExtension('EXT_float_blend') !== null,
    maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE) as number,
    gpu: info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : ''
  }
  if (!webgl2) return { ...result, reason: 'WebGL2 が使えません' }
  if (!halfFloatTarget) return { ...result, reason: '浮動小数の描画先が使えません' }
  result.halfFloatBlend = _blendWorks(renderer)
  if (!result.halfFloatBlend)
    return { ...result, reason: '浮動小数の描画先に足し合わせができません' }
  return { ...result, ok: true }
}
