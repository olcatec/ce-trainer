/**
 * 点検できる場所の印(輪)。いつもカメラを向き、ほかの物に隠れない(奥行きの検査をしない)。
 * 色で流れの段を分ける(未点検 = 青緑・選んでいる = 橙・点検中 = 黄・異常なし = 灰・異常 = 赤・直した = 緑)。
 * 押す判定は画面の上の距離で行う(BedsideScene.pick)
 */
import { Group, Mesh, MeshBasicMaterial, RingGeometry, type Camera, type Object3D } from 'three'
import type { Site } from '@/sim/ventilator/types'
import type { SiteStage } from '@/sim/ventilator/bedside/inspection'
import type { Vec3 } from '@/sim/ventilator/bedside/kit'

const _COLORS: Record<SiteStage | 'selected', number> = {
  unchecked: 0x0f9488,
  inspecting: 0xeab308,
  fixing: 0xeab308,
  normal: 0x64748b,
  abnormal: 0xdc2626,
  fixed: 0x16a34a,
  unchanged: 0x64748b,
  selected: 0xf97316
}

export class SiteMarkers {
  private readonly _group = new Group()
  private readonly _geometry = new RingGeometry(0.018, 0.023, 36)
  private readonly _items = new Map<
    Site,
    { mesh: Mesh; material: MeshBasicMaterial; stage: SiteStage }
  >()
  private _selected: Site | null = null

  constructor(parent: Object3D) {
    parent.add(this._group)
  }

  /** 印を置く場所と段(場所が増減したら作り直す) */
  set(
    anchors: Partial<Record<Site, Vec3>>,
    sites: Site[],
    stageOf: (site: Site) => SiteStage
  ): void {
    for (const [site, item] of this._items) {
      if (!sites.includes(site) || !anchors[site]) {
        this._group.remove(item.mesh)
        item.material.dispose()
        this._items.delete(site)
      }
    }
    for (const site of sites) {
      const at = anchors[site]
      if (!at) continue
      let item = this._items.get(site)
      if (!item) {
        const material = new MeshBasicMaterial({
          depthTest: false,
          transparent: true,
          opacity: 0.94,
          toneMapped: false
        })
        const mesh = new Mesh(this._geometry, material)
        mesh.renderOrder = 10
        this._group.add(mesh)
        item = { mesh, material, stage: 'unchecked' }
        this._items.set(site, item)
      }
      item.mesh.position.set(...at)
      item.stage = stageOf(site)
    }
  }

  get visible(): boolean {
    return this._group.visible
  }

  set visible(show: boolean) {
    this._group.visible = show
  }

  select(site: Site | null): void {
    this._selected = site
  }

  /** 印の場所(押す判定に使う) */
  positions(): Array<[Site, Mesh]> {
    return [...this._items].map(([site, item]) => [site, item.mesh])
  }

  /** カメラに向け、色と脈打ちを決める(描く前にカメラごとに呼ぶ) */
  face(camera: Camera, timeS: number): void {
    if (!this.visible) return
    for (const [site, item] of this._items) {
      item.mesh.quaternion.copy(camera.quaternion)
      const selected = site === this._selected
      item.material.color.setHex(_COLORS[selected ? 'selected' : item.stage])
      const pulse =
        item.stage === 'unchecked' || item.stage === 'abnormal' ? 1 + 0.15 * Math.sin(timeS * 4) : 1
      item.mesh.scale.setScalar((selected ? 1.3 : 1.04) * pulse)
    }
  }

  dispose(): void {
    for (const item of this._items.values()) item.material.dispose()
    this._geometry.dispose()
    this._items.clear()
  }
}
