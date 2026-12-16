/** 1 台のカメラで病室と液晶の間を移動する。WebGL は検査の描画と共有。 */
import {
  ACESFilmicToneMapping,
  type DirectionalLight,
  PCFShadowMap,
  PMREMGenerator,
  Scene,
  Vector2,
  WebGLRenderer,
  type WebGLRenderTarget
} from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import type { Site, View } from '@/sim/ventilator/types'
import { buildBedsideRoom } from '@/sim/ventilator/bedside/bedsideRoom'
import { BedsideDisplays } from '@/sim/ventilator/bedside/deviceDisplay'
import { siteStage } from '@/sim/ventilator/bedside/inspection'
import { Kit } from '@/sim/ventilator/bedside/kit'
import type { Humidification } from '@/sim/ventilator/bedside/look'
import { RoomLighting } from '@/sim/ventilator/bedside/roomLighting'
import { SiteMarkers } from '@/sim/ventilator/bedside/markers'
import { buildMonitor } from '@/sim/ventilator/bedside/monitorModel'
import { lightweight, roomRatio } from '@/sim/ventilator/bedside/quality'
import { PatientCircuit } from '@/sim/ventilator/bedside/patientCircuit'
import {
  BedsideCamera,
  isScreen,
  type BedsideView,
  type CameraFrame,
  type CameraView
} from '@/sim/ventilator/bedside/views'
import { BedsideOverview } from '@/sim/ventilator/bedside/overview'
import { buildWorkstation } from '@/sim/ventilator/bedside/workstation'

export class BedsideScene {
  readonly renderer: WebGLRenderer
  private readonly _scene = new Scene()
  private readonly _kit = new Kit(
    lightweight(screen.width, screen.height, matchMedia('(pointer: coarse)').matches)
  )
  private readonly _limit: number
  private readonly _lighting: RoomLighting
  private readonly _displays = new BedsideDisplays()
  private readonly _rig = new BedsideCamera(this._displays)
  private readonly _markers = new SiteMarkers(this._scene)
  private readonly _overview = new BedsideOverview(this._displays, this._markers)
  private _tiled = false
  private readonly _patient: PatientCircuit
  private readonly _keyLight: DirectionalLight
  private readonly _monitor = buildMonitor(this._kit, this._scene, this._displays.monitor)
  private readonly _pc = buildWorkstation(this._kit, this._scene, this._displays.exam)
  private _environment: WebGLRenderTarget | null = null
  private _size = new Vector2(1, 1)

  constructor(canvas: HTMLCanvasElement, sex: 'male' | 'female') {
    this.renderer = new WebGLRenderer({ canvas, antialias: true })
    this._lighting = new RoomLighting(this.renderer, this._kit.lite)
    const gl = this.renderer.getContext()
    this._limit = Math.min(
      gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),
      this.renderer.capabilities.maxTextureSize
    )
    this.renderer.toneMapping = ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 0.76
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = PCFShadowMap
    const { key, infusionOutlet: port } = buildBedsideRoom(this._kit, this._scene)
    this._keyLight = key
    const redraw = () => {
      key.shadow.needsUpdate = true
    }
    this._patient = new PatientCircuit(this._kit, this._scene, this._displays, sex, port, redraw)
    this._rig.attach(canvas)
    this.restore()
  }

  restore(): void {
    this._environment?.dispose()
    const pmrem = new PMREMGenerator(this.renderer)
    const room = new RoomEnvironment()
    this._environment = pmrem.fromScene(room, 0.04)
    pmrem.dispose()
    room.dispose()
    this._scene.environment = this._environment.texture
    this._scene.environmentIntensity = 0.36
    this._keyLight.shadow.needsUpdate = true
  }

  resize(width: number, height: number, frame?: CameraFrame): void {
    if (width <= 0 || height <= 0) return
    this._size.set(width, height)
    const canvas = this.renderer.domElement
    const ratio = this.renderer.getPixelRatio()
    if (canvas.width !== Math.floor(width * ratio) || canvas.height !== Math.floor(height * ratio))
      this.renderer.setSize(width, height, false)
    this._rig.resize(width, height, frame)
    this._overview.resize(width, height, frame)
  }

  move(view: CameraView, animate: boolean): void {
    this._tiled = view === 'overview'
    this._rig.lock(this._tiled)
    this._rig.move(view === 'overview' ? 'room' : view, animate && !this._tiled)
  }

  setView(
    view: View | null,
    humidification: Humidification,
    images: Record<number, string>,
    failed: boolean
  ): void {
    // 設定を開いていて波形の転写を保留しているときも、電源断を即座に反映する。
    this._displays.control.panel.material.color.setScalar(view?.power === 'off' ? 0 : 1)
    if (this._patient.sync(view, humidification)) {
      this._keyLight.shadow.needsUpdate = true
      if (this._rig.view === 'control' && this._rig.progress === 1) this._rig.move('control', false)
    }
    this._markers.set(this._patient.anchors, view?.inspect_sites ?? [], site =>
      siteStage(view, site)
    )
    this._displays.chart.sync(view, images, failed)
  }

  pushSamples(samples: Float32Array, channels: number): void {
    this._patient.pushSamples(samples, channels)
  }

  /** 指・マウスで決まった位置から動かした(「視点を戻す」を出す) */
  get freeMoved(): boolean {
    return !this._tiled && this._rig.moved
  }

  /** 今の視点の決まった位置へ戻す */
  resetView(): void {
    this._rig.move(this._rig.view, true)
  }

  select(site: Site | null): void {
    this._markers.select(site)
  }

  render(timeS: number, source: HTMLCanvasElement | null): number {
    this._rig.update(timeS)
    this._patient.update(timeS)
    if (source) this._displays.draw(source, timeS, this._tiled)
    const { camera, view, progress } = this._rig
    const ratio = roomRatio(
      this._kit.lite,
      window.devicePixelRatio || 1,
      progress < 1,
      Math.max(this._size.x, this._size.y),
      this._limit
    )
    if (this.renderer.getPixelRatio() !== ratio) this.renderer.setPixelRatio(ratio)
    if (this._tiled) {
      this._overview.render(this.renderer, this._lighting, this._scene, timeS)
      return 1
    }
    this._markers.visible = (view === 'patient' || view === 'device') && progress > 0.85
    this._markers.face(camera, timeS)
    this._lighting.draw(this._scene, camera)
    return progress
  }

  pick(x: number, y: number): { site?: Site; view?: BedsideView } {
    if (this._tiled) {
      const site = this._overview.pick(x, y)
      return site ? { site } : {}
    }
    const { x: width, y: height } = this._size
    const point = new Vector2((2 * x) / width - 1, 1 - (2 * y) / height)
    if (this._markers.visible) {
      const site = this._rig.pickSite(this._markers.positions(), point, width, height)
      if (site) return { site }
    }
    const view = this._rig.target(point, {
      monitor: this._monitor,
      exam: this._pc,
      control: this._patient.ventilator,
      patient: this._patient.patient,
      device: this._patient.hoses
    })
    if (view) return { view }
    return isScreen(this._rig.view) ? { view: 'room' } : {}
  }

  dispose(loseContext: boolean): void {
    this._rig.dispose()
    this._lighting.dispose()
    this._markers.dispose()
    this._patient.dispose()
    this._kit.dispose()
    this._displays.dispose()
    this._environment?.dispose()
    this._keyLight.shadow.dispose()
    this.renderer.dispose()
    if (loseContext) this.renderer.forceContextLoss()
  }
}
