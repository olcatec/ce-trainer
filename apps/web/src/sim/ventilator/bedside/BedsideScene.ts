/**
 * ベッドサイドの 3D の場面(three.js のレンダラー 1 つ。ページの WebGL はこれだけ)。
 * 患者の人形・ベッド・呼吸器・加温加湿器・回路・点検の印を 1 つの場面に置き、カメラを 2 つ持つ(患者・機器)。
 * PC は 1 つのキャンバスを上下に分け、シザーで 2 つの視点を描く(split)。スマホは 1 つの視点(タブで切り替え)。
 * 回路と頭に付くもの(気管チューブかマスク)は、組みと見える異常が変わったときだけ作り直す
 */
import {
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  type PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer
} from 'three'
import type { Site, View } from '../types'
import { AirwayModel } from './airwayModel'
import { buildCircuit } from './circuitModel'
import { buildDevice } from './deviceModel'
import { DollModel } from './dollModel'
import { siteStage } from './inspection'
import { Kit, type Vec3 } from './kit'
import { circuitKey, circuitSpec, patientLook, type Humidification, type PatientLook } from './look'
import { SiteMarkers } from './markers'
import { REST_POSE, easePose, latestPose, type BreathPose } from './motion'
import { makeCamera, pickSite, viewports, type BedsideLayout, type BedsideViewId } from './views'

export type { BedsideLayout, BedsideViewId } from './views'

export class BedsideScene {
  readonly renderer: WebGLRenderer
  private readonly _scene = new Scene()
  private readonly _kit = new Kit()
  private _parts = new Kit()
  private readonly _partsRoot = new Group()
  private readonly _cameras: Record<BedsideViewId, PerspectiveCamera>
  private readonly _doll: DollModel
  private readonly _markers: SiteMarkers
  private _airway: AirwayModel | null = null
  private _layout: BedsideLayout = 'patient'
  private _size = { width: 1, height: 1 }
  private _key = ''
  private _anchors: Partial<Record<Site, Vec3>> = {}
  private _look: PatientLook | null = null
  private _target: BreathPose = REST_POSE
  private _pose: BreathPose = REST_POSE

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.setScissorTest(true)
    this._scene.background = new Color(0xe4e9ef)
    const sun = new DirectionalLight(0xffffff, 1.9)
    sun.position.set(-1.5, 3, 2)
    this._scene.add(new HemisphereLight(0xffffff, 0x9aa5b4, 1.5), sun)
    const room = this._scene
    this._kit.box([6, 0.02, 6], [0, -0.01, 0], { color: 0xc7ced8 }, room)
    this._kit.box([6, 3, 0.02], [0, 1.5, -1.36], { color: 0xeef1f4 }, room)
    this._doll = new DollModel(this._kit, room)
    room.add(this._partsRoot)
    this._markers = new SiteMarkers(room)
    this._cameras = { patient: makeCamera('patient'), device: makeCamera('device') }
  }

  setLayout(layout: BedsideLayout): void {
    this._layout = layout
    this._aspects()
  }

  resize(width: number, height: number): void {
    if (width <= 0 || height <= 0) return
    this._size = { width, height }
    this.renderer.setSize(width, height, false)
    this._aspects()
  }

  private _aspects(): void {
    const { width, height } = this._size
    const h = this._layout === 'split' ? height / 2 : height
    for (const camera of Object.values(this._cameras)) {
      camera.aspect = width / Math.max(1, h)
      camera.updateProjectionMatrix()
    }
  }

  /** コアの view を受け取る(様子・回路の組み・見える異常・点検の段) */
  setView(view: View | null, humidification: Humidification): void {
    this._look = patientLook(view)
    const spec = circuitSpec(view, humidification)
    const key = circuitKey(spec)
    if (key !== this._key) {
      this._key = key
      this._rebuild(spec)
    }
    const sites = view?.inspect_sites ?? []
    this._markers.set(this._anchors, sites, site => siteStage(view, site))
  }

  private _rebuild(spec: ReturnType<typeof circuitSpec>): void {
    this._airway?.dispose()
    this._partsRoot.clear()
    this._parts.dispose()
    this._parts = new Kit()
    const nppv = spec.interface === 'mask'
    const device = buildDevice(this._parts, this._partsRoot, nppv, spec.humidification === 'heated')
    this._airway = new AirwayModel(this._parts, this._doll.head, spec.interface, spec.mask)
    const a = this._airway.anchors
    const port = this._doll.toWorld(a.port)
    const tip = this._doll.toWorld([
      a.port[0] + a.outward[0],
      a.port[1] + a.outward[1],
      a.port[2] + a.outward[2]
    ])
    const outward = new Vector3(...tip).sub(new Vector3(...port)).normalize()
    const circuit = buildCircuit(this._parts, this._partsRoot, spec, device, {
      port,
      outward: [outward.x, outward.y, outward.z]
    })
    const airwaySites = Object.fromEntries(
      Object.entries(a.sites).map(([site, at]) => [site, this._doll.toWorld(at)])
    )
    this._anchors = { ...device.sites, ...circuit, ...airwaySites }
  }

  /** 届いた波形(フレームごと)から、人形の動きの目標を決める */
  pushSamples(samples: Float32Array, channels: number): void {
    const pose = latestPose(samples, channels)
    if (pose) this._target = pose
  }

  select(site: Site | null): void {
    this._markers.select(site)
  }

  render(timeS: number): void {
    this._pose = easePose(this._pose, this._target, 0.5)
    this._doll.update(this._pose, this._look, timeS)
    this._airway?.update(this._look?.maskLeak ?? 0, Math.max(0, this._pose.chest))
    for (const [id, box] of viewports(this._layout, this._size)) {
      const camera = this._cameras[id]
      this._markers.face(camera, timeS)
      this.renderer.setViewport(box.x, box.y, box.width, box.height)
      this.renderer.setScissor(box.x, box.y, box.width, box.height)
      this.renderer.render(this._scene, camera)
    }
  }

  /** キャンバスの上の点(css px)に近い点検の印。無ければ null */
  pick(x: number, y: number): Site | null {
    return pickSite(this._markers.positions(), this._cameras, this._layout, this._size, x, y)
  }

  dispose(loseContext: boolean): void {
    this._airway?.dispose()
    this._markers.dispose()
    this._parts.dispose()
    this._kit.dispose()
    this.renderer.dispose()
    if (loseContext) this.renderer.forceContextLoss()
  }
}
