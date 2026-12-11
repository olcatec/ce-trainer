/**
 * X 線レンダラー。厚みの層(血管・背景)を半精度の描画先に足し合わせ、全画面の段で透視の画像にする。
 * 同じ部品を、アプリの中でその場で描くのにも、動画の書き出しにも使う(計画: 心カテマスター)。
 * 使い方: scene に VesselLayer.mesh や createThicknessMesh を足し、コマごとに render(frame)
 */
import { Scene, WebGLRenderer, type PerspectiveCamera, type WebGLRenderTarget } from 'three'
import { aimCarmCamera, createCarmCamera, type CarmAngles } from './carmCamera'
import { checkCapabilities, type Capabilities } from './capabilities'
import { DEFAULT_PARAMS, type XrayParams } from './params'
import { createPassMaterial, createTarget, gaussianWeights, PassRunner } from './passes'
import {
  BLUR_FRAGMENT,
  DISPLAY_FRAGMENT,
  LAG_FRAGMENT,
  NOISE_FRAGMENT,
  TRANSMIT_FRAGMENT
} from './shaders/post.glsl'

const _SCATTER_SIZE = 64

export class XrayRenderer {
  readonly renderer: WebGLRenderer
  readonly capabilities: Capabilities
  /** 厚みを足す層を入れる(血管・カテーテル・背景) */
  readonly scene = new Scene()
  readonly camera: PerspectiveCamera
  params: XrayParams
  private readonly _passes = new PassRunner()
  private readonly _thickness: WebGLRenderTarget
  private readonly _a: WebGLRenderTarget
  private readonly _b: WebGLRenderTarget
  private readonly _small: [WebGLRenderTarget, WebGLRenderTarget]
  private _lag: [WebGLRenderTarget, WebGLRenderTarget]
  private _primed = false
  private readonly _transmit = createPassMaterial(TRANSMIT_FRAGMENT, {
    uThickness: { value: null },
    uMu: { value: [0, 0, 0, 0] }
  })
  private readonly _blur = createPassMaterial(BLUR_FRAGMENT, {
    uMap: { value: null },
    uStep: { value: [0, 0] },
    uWeights: { value: [1, 0, 0] }
  })
  private readonly _noise = createPassMaterial(NOISE_FRAGMENT, {
    uPrimary: { value: null },
    uScatter: { value: null },
    uScatterRatio: { value: 0 },
    uQuantum: { value: 0 },
    uRead: { value: 0 },
    uFrame: { value: 0 },
    uSeed: { value: 1 }
  })
  private readonly _lagPass = createPassMaterial(LAG_FRAGMENT, {
    uCurrent: { value: null },
    uPrevious: { value: null },
    uLag: { value: 0 }
  })
  private readonly _display = createPassMaterial(DISPLAY_FRAGMENT, {
    uMap: { value: null },
    uTexel: { value: [0, 0] },
    uSharpen: { value: 0 },
    uCenter: { value: 0.2 },
    uContrast: { value: 1 },
    uCollimator: { value: 1 },
    uSoftness: { value: 0.02 },
    uVignette: { value: 0 }
  })

  constructor(canvas: HTMLCanvasElement, params: XrayParams = DEFAULT_PARAMS) {
    this.params = params
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance'
    })
    this.renderer.setPixelRatio(1)
    this.renderer.setSize(params.size, params.size, false)
    this.renderer.autoClear = false
    this.capabilities = checkCapabilities(this.renderer)
    this.camera = createCarmCamera(params)
    this._thickness = createTarget(params.size)
    this._a = createTarget(params.size)
    this._b = createTarget(params.size)
    this._small = [createTarget(_SCATTER_SIZE), createTarget(_SCATTER_SIZE)]
    this._lag = [createTarget(params.size), createTarget(params.size)]
  }

  setView(angles: CarmAngles): void {
    aimCarmCamera(this.camera, angles, this.params)
  }

  /** コマ frame を描く(ノイズの乱数はコマの番号と seed から決まる) */
  render(frame: number, seed = 1): void {
    const { renderer, params } = this
    const texel = 1 / params.size
    // 1. 厚みを足し合わせる
    renderer.setRenderTarget(this._thickness)
    renderer.setClearColor(0x000000, 0)
    renderer.clear()
    renderer.render(this.scene, this.camera)
    // 2. 透過(Beer–Lambert)
    this._set(this._transmit, { uThickness: this._thickness.texture })
    this._transmit.uniforms.uMu!.value = [
      params.muIodine,
      params.muBone,
      params.muSoft,
      params.muCatheter
    ]
    this._passes.run(renderer, this._transmit, this._a)
    // 3. 散乱のかすみ: 縮めて広くぼかす
    this._blurInto(this._a, this._small[0], [1 / _SCATTER_SIZE, 0], 1.6)
    this._blurInto(this._small[0], this._small[1], [0, 1 / _SCATTER_SIZE], 1.6)
    this._blurInto(this._small[1], this._small[0], [2 / _SCATTER_SIZE, 0], 1.6)
    this._blurInto(this._small[0], this._small[1], [0, 2 / _SCATTER_SIZE], 1.6)
    // 4. 散乱とノイズ
    this._set(this._noise, {
      uPrimary: this._a.texture,
      uScatter: this._small[1].texture,
      uScatterRatio: params.scatterRatio,
      uQuantum: params.quantumNoise,
      uRead: params.readNoise,
      uFrame: frame >>> 0,
      uSeed: seed >>> 0
    })
    this._passes.run(renderer, this._noise, this._b)
    // 5. 検出器のぼけ(ノイズの後にかけて、粒をなじませる)
    this._blurInto(this._b, this._a, [texel, 0], params.blurSigma)
    this._blurInto(this._a, this._b, [0, texel], params.blurSigma)
    // 6. コマの残像
    const [previous, next] = this._lag
    this._set(this._lagPass, {
      uCurrent: this._b.texture,
      uPrevious: previous.texture,
      uLag: this._primed ? params.lag : 0
    })
    this._passes.run(renderer, this._lagPass, next)
    this._lag = [next, previous]
    this._primed = true
    // 7. 表示
    this._set(this._display, {
      uMap: next.texture,
      uTexel: [texel, texel],
      uSharpen: params.sharpen,
      uCenter: params.windowCenter,
      uContrast: params.windowContrast,
      uCollimator: params.collimator,
      uSoftness: params.collimatorSoftness,
      uVignette: params.vignette
    })
    this._passes.run(renderer, this._display, null)
  }

  private _set(material: { uniforms: Record<string, { value: unknown }> }, values: object): void {
    for (const [name, value] of Object.entries(values)) material.uniforms[name]!.value = value
  }

  private _blurInto(
    from: WebGLRenderTarget,
    to: WebGLRenderTarget,
    step: [number, number],
    sigma: number
  ): void {
    this._set(this._blur, { uMap: from.texture, uStep: step, uWeights: gaussianWeights(sigma) })
    this._passes.run(this.renderer, this._blur, to)
  }

  dispose(): void {
    for (const target of [this._thickness, this._a, this._b, ...this._small, ...this._lag]) {
      target.dispose()
    }
    for (const material of [
      this._transmit,
      this._blur,
      this._noise,
      this._lagPass,
      this._display
    ]) {
      material.dispose()
    }
    this._passes.dispose()
    this.renderer.dispose()
  }
}
