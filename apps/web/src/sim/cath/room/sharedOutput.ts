/**
 * ほかの WebGL のレンダラー(造影の)を借りて、場面を 2D のキャンバスに描く。
 * スマホは WebGL のコンテキストの数と GPU のメモリが少なく、2 つ目を作ると古い方(造影)が失われることがある。
 * 半精度の描画先(MSAA)に描く → トーンマップと sRGB の段で 8 ビットへ(上下を反転)→ 読み出して 2D に置く。
 * 背景(何も描かなかった画素。透明度 0)はトーンマップを通さず、指定の色そのものにする。
 * 借りたレンダラーの状態(描画先・消す色・影)は元に戻す
 */
import {
  Color,
  HalfFloatType,
  SRGBColorSpace,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  WebGLRenderTarget,
  type Camera,
  type WebGLRenderer
} from 'three'

/** 端末の上限が小さければ、それに合わせる */
const _MSAA_SAMPLES = 4

const _VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`

// 読み出しは下の行から始まるので、ここで上下を反転しておく
const _FRAGMENT = /* glsl */ `
#include <tonemapping_pars_fragment>
uniform sampler2D uScene;
uniform vec3 uBackground;
varying vec2 vUv;
void main() {
  vec4 scene = texture2D(uScene, vec2(vUv.x, 1.0 - vUv.y));
  vec3 mapped = sRGBTransferOETF(vec4(ACESFilmicToneMapping(scene.rgb), 1.0)).rgb;
  gl_FragColor = vec4(mix(uBackground, mapped, clamp(scene.a, 0.0, 1.0)), 1.0);
}`

export class SharedCanvasOutput {
  private readonly _context: CanvasRenderingContext2D
  private readonly _hdr: WebGLRenderTarget
  private readonly _ldr = new WebGLRenderTarget(1, 1, { depthBuffer: false })
  private readonly _quadScene = new Scene()
  private readonly _quadCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly _quad: Mesh<PlaneGeometry, ShaderMaterial>
  private readonly _savedColor = new Color()
  /** 背景の色(sRGB の値のまま渡す) */
  private readonly _background = new Color()
  private _image: ImageData | null = null

  constructor(
    private readonly _renderer: WebGLRenderer,
    private readonly _canvas: HTMLCanvasElement
  ) {
    const context = _canvas.getContext('2d')
    if (!context) throw new Error('2D のキャンバスを使えません')
    this._context = context
    this._hdr = new WebGLRenderTarget(1, 1, {
      type: HalfFloatType,
      samples: Math.min(_MSAA_SAMPLES, _renderer.capabilities.maxSamples)
    })
    this._quad = new Mesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
        vertexShader: _VERTEX,
        fragmentShader: _FRAGMENT,
        uniforms: {
          uScene: { value: this._hdr.texture },
          uBackground: { value: this._background }
        },
        depthTest: false,
        depthWrite: false,
        toneMapped: false
      })
    )
    this._quad.frustumCulled = false
    this._quadScene.add(this._quad)
  }

  /** 画素の数で */
  setSize(width: number, height: number): void {
    const w = Math.max(1, Math.round(width))
    const h = Math.max(1, Math.round(height))
    if (this._image?.width === w && this._image.height === h) return
    this._hdr.setSize(w, h)
    this._ldr.setSize(w, h)
    this._canvas.width = w
    this._canvas.height = h
    this._image = new ImageData(w, h)
  }

  render(scene: Scene, camera: Camera, background: Color): void {
    const image = this._image
    if (!image) return
    const renderer = this._renderer
    const target = renderer.getRenderTarget()
    const shadows = renderer.shadowMap.enabled
    renderer.getClearColor(this._savedColor)
    const alpha = renderer.getClearAlpha()
    try {
      renderer.shadowMap.enabled = true
      renderer.setRenderTarget(this._hdr)
      // 背景は透明度 0 で消しておき、トーンマップの段で指定の色(sRGB)に置き換える
      renderer.setClearColor(background, 0)
      renderer.clear()
      renderer.render(scene, camera)
      renderer.shadowMap.enabled = shadows
      background.getRGB(this._background, SRGBColorSpace)
      renderer.setRenderTarget(this._ldr)
      renderer.render(this._quadScene, this._quadCamera)
      const pixels = new Uint8Array(image.data.buffer)
      renderer.readRenderTargetPixels(this._ldr, 0, 0, image.width, image.height, pixels)
    } finally {
      renderer.shadowMap.enabled = shadows
      renderer.setRenderTarget(target)
      renderer.setClearColor(this._savedColor, alpha)
    }
    this._context.putImageData(image, 0, 0)
  }

  dispose(): void {
    this._hdr.dispose()
    this._ldr.dispose()
    this._quad.geometry.dispose()
    this._quad.material.dispose()
  }
}
