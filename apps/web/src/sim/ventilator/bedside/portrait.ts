/** Blender で用意した左右共通の腕と、表情を変えられる頭部。座標は m。 */
import {
  Group,
  Mesh,
  MeshStandardMaterial,
  Raycaster,
  TextureLoader,
  Vector3,
  type Object3D
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import male from '@/sim/ventilator/bedside/assets/male.glb?url'
import maleLite from '@/sim/ventilator/bedside/assets/male-lite.glb?url'
import female from '@/sim/ventilator/bedside/assets/female.glb?url'
import femaleLite from '@/sim/ventilator/bedside/assets/female-lite.glb?url'
import { complexion } from '@/sim/ventilator/bedside/complexion'
import type { Kit } from '@/sim/ventilator/bedside/kit'
import type { PatientLook } from '@/sim/ventilator/bedside/look'

const _ASSETS = { male: [male, maleLite], female: [female, femaleLite] } as const
const _TINT = [0xfff6ed, 0xdfdbee, 0xbfc4f2] as const
type _Part = Mesh<Mesh['geometry'], MeshStandardMaterial>

function _release(parts: _Part[]): void {
  const materials = new Set(parts.map(p => p.material))
  for (const mesh of parts) mesh.geometry.dispose()
  for (const m of materials) {
    m.map?.dispose()
    m.dispose()
  }
}

function _morph(mesh: Mesh, name: string, value: number) {
  const index = mesh.morphTargetDictionary?.[name]
  if (index !== undefined && mesh.morphTargetInfluences) mesh.morphTargetInfluences[index] = value
}

export class Portrait {
  private _parts: _Part[] = []
  private _color: ReturnType<typeof complexion>[] = []
  private _ended = false
  private readonly _eyes = new Group()
  private readonly _drops: Mesh[] = []

  constructor(kit: Kit, sex: 'male' | 'female', head: Group, arms: Group[], ready: () => void) {
    const url = _ASSETS[sex][kit.lite ? 1 : 0]
    // GLB 内の画像は img-src の blob: で読む。ImageBitmapLoader の fetch は
    // 配信時の connect-src で拒否されるため、このロードだけ TextureLoader にする。
    const loader = new GLTFLoader().register(parser => {
      parser.textureLoader = new TextureLoader()
      return { name: 'BedsideTextures' }
    })
    void loader
      .loadAsync(url)
      .catch((error: unknown) => {
        if (kit.lite) throw error
        // 高精細版を未取得のまま圏外になった場合も、保存済みの軽量版で続ける。
        return loader.loadAsync(_ASSETS[sex][1])
      })
      .then(({ scene }) => {
        const parts = scene.children.filter(
          (p): p is _Part => p instanceof Mesh && p.material instanceof MeshStandardMaterial
        )
        const face = parts.find(p => p.name === 'Face')
        const arm = parts.find(p => p.name === 'Forearm')
        if (
          this._ended ||
          !face ||
          !arm ||
          parts.some(p => p.name !== 'Strands' && !p.material.map)
        ) {
          _release(parts)
          return
        }
        this._parts = parts
        for (const p of parts) {
          p.receiveShadow = p.castShadow = true
          if (p.name === 'Hair') p.material.color.setHex(0x897f7c)
          if (p.name === 'Brow') {
            p.material.color.setHex(0x907f73)
            p.material.transparent = true
            p.material.opacity = 0.73
            p.material.alphaTest = 0.07
            p.material.depthWrite = false
          }
        }
        this._color = [complexion(face), complexion(arm)]
        scene.remove(arm)
        arms.forEach((parent, i) => {
          const hand = i === 0 ? arm : arm.clone()
          hand.scale.x = i === 0 ? -1 : 1
          parent.add(hand)
        })
        this._features(kit, scene, face, sex === 'female')
        scene.rotation.x = -Math.PI / 2
        head.add(scene)
        ready()
      })
      .catch(() => {
        /* 通信エラー時は読み込み中の簡易モデルで練習を続ける。 */
      })
  }

  private _features(kit: Kit, parent: Object3D, face: Mesh, female: boolean): void {
    parent.add(this._eyes)
    const r = female ? 0.0137 : 0.0152
    for (const sign of [-1, 1]) {
      const eye = new Group()
      eye.position.set(sign * 0.029, female ? 0.0201 : 0.019, female ? 0.073 : 0.0689)
      eye.rotation.x = 0.07
      this._eyes.add(eye)
      kit.sphere(r, [0, 0, 0], { color: 0xd6c5bb, roughness: 0.31 }, eye, [1, 0.93, 1])
      kit.sphere(
        0.006,
        [0, 0, r - 0.00085],
        { color: 0x34221c, roughness: 0.27 },
        eye,
        [1, 1, 0.19]
      )
      kit.sphere(0.0028, [0, 0, r], { color: 0x110c0b, roughness: 0.24 }, eye, [1, 1, 0.21])
      kit.sphere(
        0.00076,
        [-0.0018, 0.0021, r + 0.00032],
        { color: 0xffffff, emissive: 0xaaaaaa },
        eye
      )
    }
    const ray = new Raycaster()
    for (const [x, y] of [
      [-0.034, 0.047],
      [0.018, 0.056],
      [0.04, 0.04],
      [-0.009, 0.064],
      [0.032, 0.05],
      [-0.021, 0.052],
      [-0.05, 0.037]
    ] as const) {
      ray.set(new Vector3(x, y, 0.16), new Vector3(0, 0, -1))
      const hit = ray.intersectObject(face, false)[0]
      if (!hit) continue
      const drop = kit.sphere(
        0.0024,
        [x, y, hit.point.z],
        { color: 0xe5f5ff, roughness: 0.09, opacity: 0.62 },
        parent,
        [1, 1.35, 0.8]
      )
      drop.visible = false
      this._drops.push(drop)
    }
  }

  update(look: PatientLook, time: number, neck: number): void {
    const blink = Math.max(0, 1 - Math.abs((time % 4.3) - 0.11) / 0.11)
    const shut =
      look.consciousness === 'deep'
        ? 1
        : look.consciousness === 'light'
          ? 0.55
          : blink - 0.1 * look.agitation
    this._eyes.visible = shut < 0.93
    for (const tint of this._color) tint(look.cyanosis)
    for (const p of this._parts) {
      _morph(p, 'Blink', shut)
      _morph(p, 'Accessory', look.accessory ? neck : 0)
      _morph(p, 'Effort', Math.min(1, (look.effort + look.agitation) / 3))
      if (p.material.name === 'Skin') {
        p.material.color.setHex(_TINT[look.cyanosis] ?? _TINT[0])
        p.material.roughness = 0.72 - 0.17 * look.sweating
      }
    }
    const count = [0, 3, 7][look.sweating] ?? 0
    this._drops.forEach((p, i) => (p.visible = i < count))
  }

  dispose(): void {
    this._ended = true
    _release(this._parts)
    this._parts = []
    this._color = []
  }
}
