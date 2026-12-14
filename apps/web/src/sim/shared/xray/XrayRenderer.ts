/**
 * X 線レンダラー。厚みの層(血管・背景)を半精度の描画先に足し合わせ、全画面の段で透視の画像にする。
 * 同じ部品を、アプリの中でその場で描くのにも、動画の書き出しにも使う(計画: 心カテマスター)。
 * 使い方: scene に VesselLayer.mesh や createThicknessMesh を足し、コマごとに render(frame)。
 * キャンバスを渡すと自分のレンダラーを作る(心カテ)。ほかの場面のレンダラーを渡すと、それを借りて描く
 * (人工呼吸器マスターの胸部のレントゲン。ページの WebGL のコンテキストを増やさない。capture で画素にする)
 */
import {
  Scene,
  UnsignedByteType,
  WebGLRenderer,
  WebGLRenderTarget,
  type PerspectiveCamera
} from 'three'
import { aimCarmCamera, createCarmCamera, type CarmAngles } from './carmCamera'
import { checkCapabilities, type Capabilities } from './capabilities'
import { RendererExtras } from './extras'
import { DEFAULT_PARAMS, type ChannelName, type XrayParams } from './params'
import { createTarget, gaussianWeights, PassRunner } from './passes'
import { createPipelineMaterials } from './pipeline'

const _SCATTER_SIZE = 64

export class XrayRenderer {
  readonly renderer: WebGLRenderer
  readonly capabilities: Capabilities
  /** 厚みを足す層を入れる(血管・カテーテル・背景) */
  readonly scene = new Scene()
  readonly camera: PerspectiveCamera
  params: XrayParams
  /** 確認用: 厚みの層をそのまま表示する(null ならふつうの表示) */
  debugChannel: ChannelName | null = null
  /** 白黒を反転する(胸部の X 線写真の見え方: 空気が黒・骨が白。透視は空気が白) */
  invert = false
  /** 借りたレンダラー(捨てるときにレンダラーとコンテキストを残す) */
  private readonly _borrowed: boolean
  private readonly _extras = new RendererExtras()
  private readonly _passes = new PassRunner()
  private readonly _thickness: WebGLRenderTarget
  private readonly _a: WebGLRenderTarget
  private readonly _b: WebGLRenderTarget
  private readonly _small: [WebGLRenderTarget, WebGLRenderTarget]
  private _lag: [WebGLRenderTarget, WebGLRenderTarget]
  private _primed = false
  private readonly _m = createPipelineMaterials()

  /**
   * canvas: 自分のレンダラーを作って、その画面に描く。
   * WebGLRenderer: ほかの場面のレンダラーを借りる(大きさ・画素比などには触らない。描くのは capture の描画先だけ)
   */
  constructor(target: HTMLCanvasElement | WebGLRenderer, params: XrayParams = DEFAULT_PARAMS) {
    this.params = params
    this._borrowed = target instanceof WebGLRenderer
    if (target instanceof WebGLRenderer) {
      this.renderer = target
    } else {
      this.renderer = new WebGLRenderer({
        canvas: target,
        antialias: false,
        alpha: false,
        depth: false,
        stencil: false,
        powerPreference: 'high-performance'
      })
      this.renderer.setPixelRatio(1)
      this.renderer.setSize(params.size, params.size, false)
      this.renderer.autoClear = false
    }
    this.capabilities = checkCapabilities(this.renderer)
    this.camera = createCarmCamera(params)
    this._thickness = createTarget(params.size)
    this._a = createTarget(params.size)
    this._b = createTarget(params.size)
    this._small = [createTarget(_SCATTER_SIZE), createTarget(_SCATTER_SIZE)]
    this._lag = [createTarget(params.size), createTarget(params.size)]
  }

  /** コマの残像を捨てる(別の動画を描き始めるとき。前の動画の最後のコマを持ち越さない) */
  resetTemporal(): void {
    this._primed = false
  }

  /** target は、アイソセンターに置く点(寝台の位置。省くと原点) */
  setView(angles: CarmAngles, target?: readonly [number, number, number]): void {
    aimCarmCamera(this.camera, angles, this.params, target)
  }

  /** コマ frame を描く(ノイズの乱数はコマの番号と seed から決まる)。output を省くと画面へ */
  render(frame: number, seed = 1, output: WebGLRenderTarget | null = null): void {
    const { renderer, params } = this
    const texel = 1 / params.size
    this._primary()
    if (this.debugChannel) {
      // 確認用の表示は画面にだけ出す
      this._extras.showChannel(renderer, this._passes, this._thickness.texture, this.debugChannel)
      return
    }
    // 4. 散乱とノイズ
    this._set(this._m.noise, {
      uPrimary: this._a.texture,
      uScatter: this._small[1].texture,
      uScatterRatio: params.scatterRatio,
      uQuantum: params.quantumNoise,
      uRead: params.readNoise,
      uExposure: params.windowCenter,
      uFrame: frame >>> 0,
      uSeed: seed >>> 0
    })
    this._passes.run(renderer, this._m.noise, this._b)
    // 明暗の圧縮に使う、さらに広くぼかした透過(幅およそ 2 cm。散乱のかすみはもう使わないので上書きする)
    this._blurInto(this._small[1], this._small[0], [4 / _SCATTER_SIZE, 0], 1.6)
    this._blurInto(this._small[0], this._small[1], [0, 4 / _SCATTER_SIZE], 1.6)
    // 5. 検出器のぼけ(ノイズの後にかけて、粒をなじませる)
    this._blurInto(this._b, this._a, [texel, 0], params.blurSigma)
    this._blurInto(this._a, this._b, [0, texel], params.blurSigma)
    // 6. コマの残像
    const [previous, next] = this._lag
    this._set(this._m.lag, {
      uCurrent: this._b.texture,
      uPrevious: previous.texture,
      uLag: this._primed ? params.lag : 0
    })
    this._passes.run(renderer, this._m.lag, next)
    this._lag = [next, previous]
    this._primed = true
    // 輪郭の強調に使う、ぼかした画像(_a と _b はもう使わない)。5 点のぼかしの間隔を広げて幅を出す
    const reach = (texel * params.sharpenRadius) / 1.2
    this._blurInto(next, this._a, [reach, 0], 1.2)
    this._blurInto(this._a, this._b, [0, reach], 1.2)
    // 7. 表示
    this._set(this._m.display, {
      uMap: next.texture,
      uLow: this._small[1].texture,
      uCompress: params.rangeCompression,
      uAround: this._b.texture,
      uSharpen: params.sharpen,
      uCenter: params.windowCenter,
      uContrast: params.windowContrast,
      uCollimator: params.collimator,
      uSoftness: params.collimatorSoftness,
      uVignette: params.vignette,
      uBlack: params.blackLevel,
      uWhite: params.whiteLevel,
      uDisplayNoise: params.displayNoise,
      uInvert: this.invert ? 1 : 0,
      uFrame: frame >>> 0,
      uSeed: (seed ^ 0x5bd1e995) >>> 0
    })
    this._passes.run(renderer, this._m.display, output)
  }

  /**
   * コマ frame を 8 ビットの描画先に描き、上の行から並べたグレーの画素(1 画素 1 バイト)で返す。
   * 借りたレンダラーでも、その画面には描かない(描画先は終わったら null に戻す)
   */
  capture(frame: number, seed = 1): Uint8Array {
    const { size } = this.params
    const target = new WebGLRenderTarget(size, size, {
      type: UnsignedByteType,
      depthBuffer: false,
      stencilBuffer: false
    })
    try {
      this.render(frame, seed, target)
      const rgba = new Uint8Array(size * size * 4)
      this.renderer.readRenderTargetPixels(target, 0, 0, size, size, rgba)
      // 読んだ画素は下の行から並ぶ
      const gray = new Uint8Array(size * size)
      for (let y = 0; y < size; y++) {
        const from = (size - 1 - y) * size * 4
        for (let x = 0; x < size; x++) gray[y * size + x] = rgba[from + x * 4]!
      }
      return gray
    } finally {
      this.renderer.setRenderTarget(null)
      target.dispose()
    }
  }

  /** 厚み → 透過 → 散乱のかすみ(縮めてぼかした画像)まで */
  private _primary(): void {
    const { renderer, params } = this
    // 1. 厚みを足し合わせる
    renderer.setRenderTarget(this._thickness)
    renderer.setClearColor(0x000000, 0)
    renderer.clear()
    renderer.render(this.scene, this.camera)
    // 2. 透過(Beer–Lambert)
    this._set(this._m.transmit, { uThickness: this._thickness.texture })
    this._m.transmit.uniforms.uMu!.value = [
      params.muIodine,
      params.muBone,
      params.muSoft,
      params.muCatheter
    ]
    this._passes.run(renderer, this._m.transmit, this._a)
    // 3. 散乱のかすみ: 縮めて広くぼかす
    this._blurInto(this._a, this._small[0], [1 / _SCATTER_SIZE, 0], 1.6)
    this._blurInto(this._small[0], this._small[1], [0, 1 / _SCATTER_SIZE], 1.6)
    this._blurInto(this._small[1], this._small[0], [2 / _SCATTER_SIZE, 0], 1.6)
    this._blurInto(this._small[0], this._small[1], [0, 2 / _SCATTER_SIZE], 1.6)
  }

  /**
   * 明るさの基準を、いまの場面の中央の透過の平均に合わせる(自動露出にあたる)。
   * 造影前の状態で 1 回だけ呼ぶ(動画の途中で測り直すと、明るさが脈打つ)。測った値を返す
   */
  calibrateExposure(): number {
    this._primary()
    const mean = this._extras.meter(this.renderer, this._passes, this._small[1].texture)
    this.params = { ...this.params, windowCenter: mean }
    return mean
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
    this._set(this._m.blur, { uMap: from.texture, uStep: step, uWeights: gaussianWeights(sigma) })
    this._passes.run(this.renderer, this._m.blur, to)
  }

  dispose(): void {
    for (const target of [this._thickness, this._a, this._b, ...this._small, ...this._lag]) {
      target.dispose()
    }
    for (const material of Object.values(this._m)) material.dispose()
    this._extras.dispose()
    this._passes.dispose()
    // 借りたレンダラーは持ち主が捨てる
    if (this._borrowed) return
    this.renderer.dispose()
    // コンテキストもすぐ手放す(スマホは数の上限が小さく、残すと次に作ったものが失われる)
    this.renderer.forceContextLoss()
  }
}
