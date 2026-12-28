import { type Group, Mesh, Texture, TextureLoader, type Material, type Object3D } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import decoder from 'three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js?url'
import wasm from 'three/examples/jsm/libs/draco/gltf/draco_decoder.wasm?url'
import { isPhone } from '@/pwa/phone'
import type { Device } from '@/sim/cleaning/devices'
import type { Dirt } from '@/sim/cleaning/dirt'
import { cleaningAssets as _models } from '@/sim/cleaning/assets'

import { modelKey } from '@/sim/cleaning/units'
import { isolateHousing } from '@/sim/cleaning/housing'
import { allowLookahead, ModelLookahead } from '@/sim/cleaning/modelLookahead'

function _dispose(group: Object3D) {
  const materials = new Set<Material>()
  group.traverse(node => {
    if (!(node instanceof Mesh)) return
    node.geometry.dispose()
    for (const mat of [node.material].flat()) materials.add(mat)
  })
  const textures = new Set<Texture>()
  for (const mat of materials) {
    for (const item of Object.values(mat)) if (item instanceof Texture) textures.add(item)
    mat.dispose()
  }
  for (const texture of textures) {
    if (texture.image instanceof ImageBitmap) texture.image.close()
    texture.dispose()
  }
}

export class Models {
  private readonly _decoder = new DRACOLoader()
    .setDecoderPath({ js: decoder, wasm })
    .setWorkerLimit(2)
  // GLB内の画像はimg-srcで許可されたblob URLを画像として読む。
  // 既定のImageBitmapLoaderはfetchを使うため、ビルド版のCSPで拒否される。
  private readonly _loader = new GLTFLoader().setDRACOLoader(this._decoder).register(parser => {
    parser.textureLoader = new TextureLoader()
    return { name: 'cleaning-embedded-images' }
  })
  private readonly _cache = new Map<string, Promise<Group>>()
  private readonly _phone = isPhone()
  private readonly _ahead = new ModelLookahead()
  private _revision = 0
  private readonly _dirt: Dirt | undefined
  constructor(dirt?: Dirt) {
    this._dirt = dirt
  }

  /** プレイ中に保持するのは現在の機器、次の候補、直前の候補まで。 */
  async prepare(
    { device, unit = 0, following }: { device: Device; unit?: number; following?: Device },
    active = { device, unit }
  ) {
    const revision = ++this._revision
    const next = this.get(device, unit)
    for (const [id, item] of this._cache) {
      if (this._cache.size <= 3) break
      if (id === modelKey(device, unit) || id === modelKey(active.device, active.unit)) continue
      this._cache.delete(id)
      void item.then(_dispose, () => {})
    }
    const model = await next
    if (revision !== this._revision) return model
    const connection = 'connection' in navigator ? navigator.connection : undefined
    const canFetch = following && !document.hidden && navigator.onLine && allowLookahead(connection)
    this._ahead.prepare(canFetch ? this._url(following) : undefined)
    return model
  }
  get(device: Device, unit = 0) {
    const key = modelKey(device, unit)
    const hit = this._cache.get(key)
    if (hit) {
      this._cache.delete(key)
      this._cache.set(key, hit)
      return hit
    }
    const result = this._load(device, unit)
    void result.catch(() => {
      if (this._cache.get(key) === result) this._cache.delete(key)
    })
    this._cache.set(key, result)
    return result
  }

  private _url(device: Device) {
    const mobile = this._phone && _models['./models/mobile/mobile-' + device + '.glb']
    return mobile || _models['./models/' + device + '.glb']
  }

  private async _read(url: string) {
    const pending = this._ahead.take(url)
    const bytes = pending && (await pending)
    return bytes ? await this._loader.parseAsync(bytes, '') : await this._loader.loadAsync(url)
  }

  private async _load(device: Device, unit: number) {
    const url = this._url(device)
    if (!url) throw new Error(device)
    const { scene } = await this._read(url).catch(error => {
      const standard = _models['./models/' + device + '.glb']
      if (!standard || standard === url) throw error
      return this._read(standard)
    })
    scene.traverse(node => {
      if (!(node instanceof Mesh)) return
      if (node.parent?.name.startsWith('anim') || node.name.startsWith('anim')) {
        node.visible = false
        return
      }
      isolateHousing(node, device, unit)
      for (const mat of [node.material].flat()) this._dirt?.attach(mat)
    })
    scene.scale.setScalar(1000)
    return scene
  }
  // 次の1台を展開中に残り8秒になった場合も、完了後の追加取得を無効にする。
  stopLookahead() {
    this._revision++
    this._ahead.prepare()
  }

  dispose() {
    this.stopLookahead()
    for (const item of this._cache.values()) void item.then(_dispose, () => {})
    this._decoder.dispose()
    this._cache.clear()
  }
}
