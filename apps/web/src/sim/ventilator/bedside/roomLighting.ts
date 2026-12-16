import {
  DepthTexture,
  HalfFloatType,
  LinearFilter,
  NoBlending,
  RedFormat,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type PerspectiveCamera,
  type Scene,
  type WebGLRenderer
} from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import {
  compositeFragment,
  occlusionFragment,
  screenVertex
} from '@/sim/ventilator/bedside/occlusionShaders'

/** 1 回描いた病室の深度を使い、物が接する部分に柔らかい陰を加える。 */
export class RoomLighting {
  private readonly _hdr: boolean
  private readonly _frame = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    depthTexture: new DepthTexture(1, 1)
  })
  private readonly _shade = new WebGLRenderTarget(1, 1, {
    format: RedFormat,
    depthBuffer: false,
    minFilter: LinearFilter,
    magFilter: LinearFilter
  })
  private readonly _clip = new Vector2()
  private readonly _pixel = new Vector2()
  private readonly _tangent = new Vector2()
  private readonly _offset = new Vector2()
  private readonly _occlusion = this._pass(occlusionFragment, false)
  private readonly _composite = this._pass(compositeFragment, true)
  private readonly _quad = new FullScreenQuad(this._occlusion)
  private readonly _size = new Vector2()

  constructor(
    private readonly _renderer: WebGLRenderer,
    lite: boolean
  ) {
    this._hdr = !lite && _renderer.extensions.has('EXT_color_buffer_float')
  }

  private _pass(fragmentShader: string, toneMapped: boolean) {
    return new ShaderMaterial({
      vertexShader: screenVertex,
      fragmentShader,
      toneMapped,
      depthTest: false,
      depthWrite: false,
      blending: NoBlending,
      uniforms: {
        clipPlanes: { value: this._clip },
        pixel: { value: this._pixel },
        tangent: { value: this._tangent },
        offsetUV: { value: this._offset },
        depthMap: { value: this._frame.depthTexture },
        room: { value: this._frame.texture },
        lightMap: { value: this._shade.texture }
      }
    })
  }

  draw(scene: Scene, camera: PerspectiveCamera, tiled = false): void {
    const renderer = this._renderer
    const size = renderer.getDrawingBufferSize(this._size)
    const w = size.x
    const h = tiled ? Math.ceil(size.y / 2) : size.y
    // 4K 相当を超える場合とスマホは追加の描画バッファを確保しない。
    if (!this._hdr || w * h > 8400000 || w < 2 || h < 2) {
      renderer.render(scene, camera)
      return
    }
    if (w !== this._frame.width || h !== this._frame.height) {
      this._frame.setSize(w, h)
      this._frame.samples = w * h > 2400000 ? 0 : Math.min(renderer.capabilities.maxSamples, 4)
      this._shade.setSize(Math.ceil(w / 2), Math.ceil(h / 2))
    }
    this._clip.set(camera.near, camera.far)
    const matrix = camera.projectionMatrix.elements
    this._tangent.set(1 / matrix[0], 1 / matrix[5])
    this._offset.set(matrix[8], matrix[9])
    this._pixel.set(1 / w, 1 / h)
    const prior = renderer.getRenderTarget()
    try {
      renderer.setRenderTarget(this._frame)
      renderer.render(scene, camera)
      renderer.setRenderTarget(this._shade)
      this._quad.material = this._occlusion
      this._quad.render(renderer)
    } finally {
      renderer.setRenderTarget(prior)
    }
    this._quad.material = this._composite
    this._quad.render(renderer)
  }

  dispose(): void {
    this._shade.dispose()
    this._frame.dispose()
    this._occlusion.dispose()
    this._composite.dispose()
    this._quad.dispose()
  }
}
