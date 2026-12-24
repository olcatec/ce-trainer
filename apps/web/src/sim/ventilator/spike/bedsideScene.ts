/**
 * 描画の試作の three.js の仮の場面(ベッド・箱の人形・呼吸器の箱・床の影・光 2 つ)。
 * 呼吸に合わせて胸の箱を少し膨らませる。視点は「機器」(呼吸器)と「患者」の 2 つ
 */
import type { BufferGeometry } from 'three'
import {
  BoxGeometry,
  Color,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  WebGLRenderer,
  type Material
} from 'three'
import { BREATH_PERIOD_S, INSPIRATION_S, phaseOf } from './fakeSignals'

export type BedsideView = 'device' | 'patient'

/** レンダラーの作り方(診断で作り方を変えて試すため) */
export interface BedsideOptions {
  antialias: boolean
  powerPreference?: WebGLPowerPreference
  failIfMajorPerformanceCaveat?: boolean
  /** 影(shadowMap)を使うか */
  shadows: boolean
}

export const DEFAULT_BEDSIDE_OPTIONS: BedsideOptions = { antialias: true, shadows: true }

const _VIEWS: Record<BedsideView, { eye: [number, number, number]; at: [number, number, number] }> =
  {
    device: { eye: [1.6, 1.6, 2.2], at: [0.9, 1.0, 0.2] },
    patient: { eye: [-1.4, 2.2, 2.4], at: [0, 0.75, 0] }
  }

export class BedsideScene {
  readonly renderer: WebGLRenderer
  private readonly _scene = new Scene()
  private readonly _camera = new PerspectiveCamera(45, 1, 0.1, 30)
  private readonly _chest: Mesh
  private readonly _materials: Material[] = []
  private readonly _geometries: BufferGeometry[] = []

  constructor(canvas: HTMLCanvasElement, options: BedsideOptions = DEFAULT_BEDSIDE_OPTIONS) {
    const { shadows, ...context } = options
    this.renderer = new WebGLRenderer({ canvas, ...context })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.shadowMap.enabled = shadows
    this.renderer.shadowMap.type = PCFSoftShadowMap
    this._scene.background = new Color(0xe2e8f0)

    const hemi = new HemisphereLight(0xffffff, 0x94a3b8, 1.4)
    const sun = new DirectionalLight(0xffffff, 2.2)
    sun.position.set(2, 4, 2)
    sun.castShadow = shadows
    sun.shadow.mapSize.set(1024, 1024)
    this._scene.add(hemi, sun)

    const floorMaterial = this._material(0xcbd5e1)
    const floorGeometry = new PlaneGeometry(8, 8)
    this._geometries.push(floorGeometry)
    const floor = new Mesh(floorGeometry, floorMaterial)
    floor.rotation.x = -Math.PI / 2
    floor.receiveShadow = true
    this._scene.add(floor)

    this._box([0.9, 0.5, 2.0], [0, 0.25, 0], 0x94a3b8) // ベッドの台
    this._box([0.9, 0.12, 2.0], [0, 0.56, 0], 0xf8fafc) // マットレス
    this._box([0.26, 0.24, 0.26], [0, 0.78, -0.75], 0xf2c9a0) // 頭
    this._chest = this._box([0.5, 0.22, 0.6], [0, 0.73, -0.3], 0x7dd3fc) // 胸(病衣)
    this._box([0.46, 0.18, 0.5], [0, 0.71, 0.25], 0x7dd3fc) // 腰
    this._box([0.16, 0.14, 0.7], [-0.12, 0.69, 0.82], 0x60a5fa) // 脚
    this._box([0.16, 0.14, 0.7], [0.12, 0.69, 0.82], 0x60a5fa)
    this._box([0.45, 1.2, 0.4], [0.95, 0.6, -0.4], 0xe5e7eb) // 呼吸器の本体
    this._box([0.42, 0.3, 0.04], [0.95, 1.05, -0.18], 0x0f172a) // 呼吸器の画面
    this.setView('patient')
  }

  setView(view: BedsideView): void {
    const { eye, at } = _VIEWS[view]
    this._camera.position.set(...eye)
    this._camera.lookAt(...at)
  }

  resize(width: number, height: number): void {
    if (width <= 0 || height <= 0) return
    this.renderer.setSize(width, height, false)
    this._camera.aspect = width / height
    this._camera.updateProjectionMatrix()
  }

  /** timeS の呼吸に合わせて胸を動かして描く */
  render(timeS: number): void {
    const inBreath = phaseOf(timeS, BREATH_PERIOD_S) * BREATH_PERIOD_S
    const fill =
      inBreath < INSPIRATION_S
        ? inBreath / INSPIRATION_S
        : Math.exp(-(inBreath - INSPIRATION_S) / 0.45)
    this._chest.scale.y = 1 + fill * 0.25
    this.renderer.render(this._scene, this._camera)
  }

  /** GPU の名前(取れなければ空) */
  gpu(): string {
    const gl = this.renderer.getContext()
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    return info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : ''
  }

  /** 片付ける。loseContext なら WebGL のコンテキストも手放す(方式 B) */
  dispose(loseContext: boolean): void {
    for (const geometry of this._geometries) geometry.dispose()
    for (const material of this._materials) material.dispose()
    this.renderer.dispose()
    if (loseContext) this.renderer.forceContextLoss()
  }

  private _material(color: number): MeshStandardMaterial {
    const material = new MeshStandardMaterial({ color, roughness: 0.8 })
    this._materials.push(material)
    return material
  }

  private _box(
    size: [number, number, number],
    position: [number, number, number],
    color: number
  ): Mesh {
    const geometry = new BoxGeometry(...size)
    this._geometries.push(geometry)
    const mesh = new Mesh(geometry, this._material(color))
    mesh.position.set(...position)
    mesh.castShadow = true
    mesh.receiveShadow = true
    this._scene.add(mesh)
    return mesh
  }
}
