/**
 * 胸部のレントゲンを 1 枚描いて、グレーの画素にする(docs/specs/ventilator-screen.md「レントゲン」)。
 * X 線のレンダラーと骨の素材は心カテと共通(sim/shared/xray)。肺・縦隔・陰影・チューブは chestGeometry.ts。
 * レンダラーは借りる(ベッドサイドの 3D のもの。RendererLender)。描くたびに場面と描画先を作って、描いたら捨てる
 * (借りたコンテキストに物を残さない。コンテキストが失われて戻っても、作り直しの心配が無い)。
 * 明るさの基準は、正常の胸(陰影なし)で 1 回だけ測ってそろえる(異常な肺で測ると、白い肺が明るく補正されて見えなくなる)
 */
import {
  CatmullRomCurve3,
  LatheGeometry,
  Vector2,
  TubeGeometry,
  Vector3,
  type Material,
  type Mesh,
  type WebGLRenderer
} from 'three'
import airwayUrl from '@/sim/shared/xray/assets/airway.glb?url'
import cavityData from '@/sim/shared/xray/assets/cavity.json'
import lungVesselsUrl from '@/sim/shared/xray/assets/lung-vessels.glb?url'
import ribsUrl from '@/sim/shared/xray/assets/ribs.glb?url'
import shoulderUrl from '@/sim/shared/xray/assets/shoulder.glb?url'
import spineInfo from '@/sim/shared/xray/assets/spine.json'
import spineUrl from '@/sim/shared/xray/assets/spine.glb?url'
import { createThicknessMesh } from '@/sim/shared/xray/backgroundLayer'
import { addBone, loadBoneAsset, type BoneAsset } from '@/sim/shared/xray/boneLayer'
import { DEFAULT_PARAMS, type XrayParams } from '@/sim/shared/xray/params'
import { XrayRenderer } from '@/sim/shared/xray/XrayRenderer'
import {
  airwayFrom,
  bronchusPath,
  chestLayers,
  hilum,
  layersGeometry,
  opacityField,
  opacityLayers,
  OPACITY_LEVELS,
  shrinkToward,
  splitBySide,
  torsoProfile,
  tubePath,
  type Airway,
  type Cavity,
  type Side,
  type Vec3
} from './chestGeometry'
import { chestXraySpec, type ChestXraySpec } from './chestSpec'
import type { ChestView } from '../questionTypes'

/** 写真の 1 辺(画素) */
export const RADIOGRAPH_SIZE = 768

/** 出典の表示に使う文(配布元の指定のまま) */
export const RADIOGRAPH_CREDIT = spineInfo.source.credit

/**
 * 胸部の写真の数値【推定: 臥位のポータブル撮影の見え方に寄せた】。幾何は線源–検出器 115 cm・視野 46 cm(アイソセンターで約 40 cm)。
 * 透視(心カテ)より粒を少なく、大きな明暗の差を強く縮め(縦隔と肺の両方が読める画像処理)、コリメータの丸い縁は出さない
 */
export const RADIOGRAPH_PARAMS: XrayParams = {
  ...DEFAULT_PARAMS,
  size: RADIOGRAPH_SIZE,
  sourceToIso: 1000,
  sourceToDetector: 1150,
  fieldOfView: 420,
  scatterRatio: 0.35,
  quantumNoise: 0.01,
  readNoise: 0.006,
  blurSigma: 0.8,
  lag: 0,
  sharpen: 1.2,
  sharpenRadius: 2.5,
  rangeCompression: 0.35,
  windowContrast: 1.4,
  blackLevel: 0.04,
  whiteLevel: 0.96,
  displayNoise: 0.006,
  collimator: 2,
  collimatorSoftness: 0.02,
  vignette: 0
}

/** 体幹の外の、胸壁の軟部の厚み(mm): 横・前後(心カテの胸部の背景と同じ) */
const _BODY_WALL_MM = [18, 25]
/** チューブ(外径 11 mm・内径 8 mm)と、X 線に写る線(径 1.2 mm)【推定: 内径 7.5〜8 mm の成人の気管チューブ】 */
const _TUBE_OUTER_MM = 5.5
const _TUBE_INNER_MM = 4
const _TUBE_LINE_MM = 0.6
/** 気胸の臓側胸膜の線(縮んだ肺の表面の殻): 内側の肺の縮みの割合と、殻の軟部の重み【推定: 写真で 1〜2 画素の線になる値】 */
const _PLEURA_SCALE = 0.975
const _PLEURA_WEIGHT = 0.7
/**
 * 明るさの基準を、測った値(縦隔を含む中央の平均)からこの倍だけ透過の多い側へずらす。肺が黒く潰れず、
 * 気胸の空気(肺より黒い)と肺の差が見えるように【推定】
 */
const _EXPOSURE_SHIFT = 2

const _cavity = cavityData as unknown as Cavity

interface Assets {
  bones: BoneAsset[]
  airway: BoneAsset
  vessels: BoneAsset
  airwayLine: Airway
}

let _assets: Promise<Assets> | null = null

/** 素材を読む(1 回だけ。WebGL は使わない) */
export function loadRadiographAssets(): Promise<Assets> {
  _assets ??= Promise.all(
    [spineUrl, ribsUrl, shoulderUrl, airwayUrl, lungVesselsUrl].map(loadBoneAsset)
  ).then(([spine, ribs, shoulder, airway, vessels]) => ({
    bones: [spine!, ribs!, shoulder!],
    airway: airway!,
    vessels: vessels!,
    airwayLine: airwayFrom(airway!.outer.getAttribute('position').array)
  }))
  _assets.catch(() => {
    _assets = null
  })
  return _assets
}

/** 写真の中心(アイソセンターに置く点): 胸郭の横の中ほど・肺尖から肋骨横隔膜角まで */
function _center(): Vec3 {
  const b = _cavity.ribBounds
  return [(b[0]![0] + b[0]![1]) / 2, (b[1]![0] + b[1]![1]) / 2, (b[2]![0] + b[2]![1]) / 2 + 35]
}

/** 場面を組み立てる。後で捨てる形(geometry)を返す */
function _build(xray: XrayRenderer, assets: Assets, spec: ChestXraySpec): { dispose(): void } {
  const reference = xray.params.sourceToIso
  const scene = xray.scene
  const made: { dispose(): void }[] = []
  const add = (mesh: ReturnType<typeof createThicknessMesh>) => {
    scene.add(mesh)
    made.push(mesh.material as { dispose(): void })
  }
  const own = <T extends { dispose(): void }>(geometry: T): T => {
    made.push(geometry)
    return geometry
  }
  // 骨(心カテと同じ素材)
  const cancellous = spineInfo.bone.cancellous
  for (const bone of assets.bones) addBone(scene, bone, reference, cancellous)
  for (const child of scene.children) made.push((child as Mesh).material as Material)
  // 素材の形も、借りたコンテキストから手放す(JavaScript の中身は残り、次に描くときに送り直される)
  for (const bone of assets.bones) made.push(bone.outer, ...(bone.inner ? [bone.inner] : []))
  made.push(assets.airway.outer)
  // 体幹(軟部): 胸郭の外まわりに合わせた回転体(肩で張り出し、首で細る)。回転の軸は z、断面は横幅で割った値
  const bounds = _cavity.ribBounds
  const halfWidth = (bounds[0]![1] - bounds[0]![0]) / 2 + _BODY_WALL_MM[0]!
  const halfDepth = (bounds[1]![1] - bounds[1]![0]) / 2 + _BODY_WALL_MM[1]!
  const profile = torsoProfile(halfWidth, bounds[2]![1]).map(([r, z]) => new Vector2(r, z))
  const lathe = own(new LatheGeometry(profile, 64))
  // LatheGeometry は y を軸に回すので、z を軸に直す(y → z)
  lathe.rotateX(Math.PI / 2)
  const torso = createThicknessMesh(lathe, 'soft', reference)
  torso.scale.set(halfWidth, halfDepth, 1)
  torso.position.set((bounds[0]![0] + bounds[0]![1]) / 2, (bounds[1]![0] + bounds[1]![1]) / 2, 0)
  torso.updateMatrixWorld()
  add(torso)
  // 気管と主気管支の空気(縦隔の偏りで動かす)
  const shift = spec.mediastinumShiftMm
  const trachea = createThicknessMesh(assets.airway.outer, 'soft', reference, -1)
  trachea.position.x = shift * 0.6
  trachea.updateMatrixWorld()
  add(trachea)
  const airway: Airway = {
    centerline: assets.airwayLine.centerline.map(([x, y, z]): Vec3 => [x + shift * 0.6, y, z]),
    carina: [
      assets.airwayLine.carina[0] + shift * 0.6,
      assets.airwayLine.carina[1],
      assets.airwayLine.carina[2]
    ]
  }
  for (const side of ['right', 'left'] as const) {
    const curve = new CatmullRomCurve3(bronchusPath(airway, side).map(p => new Vector3(...p)))
    const radius = side === 'right' ? 7 : 6
    add(
      createThicknessMesh(
        own(new TubeGeometry(curve, 24, radius, 10, false)),
        'soft',
        reference,
        -0.85
      )
    )
  }
  // 肺(左右)・気胸の胸腔の空気・陰影・肺の中の血管
  const layers = chestLayers(_cavity, airway, spec)
  const midX = _cavity.midlineX + shift
  const vessels = splitBySide(assets.vessels.outer, midX)
  for (const side of ['right', 'left'] as const) {
    const s = spec[side]
    const center = hilum(_cavity, airway, side, shift)
    const onSide = (x: number) => (side === 'right' ? x < midX : x >= midX)
    const shrink = (geometry: ReturnType<typeof layersGeometry>) => {
      shrinkToward(geometry.getAttribute('position').array as Float32Array, center, s.scale, onSide)
      return geometry
    }
    const lung = own(shrink(layersGeometry(_cavity, [layers[side].lung])))
    const mediastinum = own(layersGeometry(_cavity, layers[side].mediastinum))
    if (s.scale < 1) {
      // 胸腔はすべて空気(重み −1)にし、縮んだ肺の所に組織を足し戻す。縦隔は縮めず、空気をすべて戻す
      const space = own(layersGeometry(_cavity, [layers[side].lung]))
      add(createThicknessMesh(space, 'soft', reference, -1))
      add(createThicknessMesh(lung, 'soft', reference, 1 - s.air))
      add(createThicknessMesh(mediastinum, 'soft', reference, 1))
      // 臓側胸膜の線: 縮んだ肺の表面の薄い殻(少しだけ小さい肺を引く)。接線の向きに長く通るので、ふちが細い白い線になる
      const inner = own(layersGeometry(_cavity, [layers[side].lung]))
      const innerPositions = inner.getAttribute('position').array as Float32Array
      shrinkToward(innerPositions, center, s.scale * _PLEURA_SCALE, onSide)
      add(createThicknessMesh(lung, 'soft', reference, _PLEURA_WEIGHT))
      add(createThicknessMesh(inner, 'soft', reference, -_PLEURA_WEIGHT))
    } else {
      add(createThicknessMesh(lung, 'soft', reference, -s.air))
      add(createThicknessMesh(mediastinum, 'soft', reference, s.air))
    }
    const field = opacityField(spec.pattern, _cavity, airway, side, shift)
    const opacity = opacityLayers(_cavity, layers[side], field, s.opacity)
    if (opacity.length > 0) {
      const geometry = own(shrink(layersGeometry(_cavity, opacity)))
      add(createThicknessMesh(geometry, 'soft', reference, s.air / OPACITY_LEVELS))
    }
    const vessel = own(vessels[side])
    vessel.translate(shift * 0.3, 0, 0)
    shrinkToward(vessel.getAttribute('position').array as Float32Array, center, s.scale)
    add(createThicknessMesh(vessel, 'soft', reference, s.air))
  }
  // 気管チューブ(壁は軟部の輪・X 線に写る線)
  if (spec.tube) {
    const top = _cavity.ribBounds[2]![1] + 160
    const path = tubePath(airway, spec.tube.tipToCarinaMm, top).map(p => new Vector3(...p))
    const curve = new CatmullRomCurve3(path, false, 'centripetal')
    const segments = 120
    add(
      createThicknessMesh(
        own(new TubeGeometry(curve, segments, _TUBE_OUTER_MM, 14, false)),
        'soft',
        reference,
        1
      )
    )
    add(
      createThicknessMesh(
        own(new TubeGeometry(curve, segments, _TUBE_INNER_MM, 14, false)),
        'soft',
        reference,
        -1
      )
    )
    const line = new CatmullRomCurve3(
      path.map(p => p.clone().add(new Vector3(-_TUBE_OUTER_MM + 1, 0, 0))),
      false,
      'centripetal'
    )
    add(
      createThicknessMesh(
        own(new TubeGeometry(line, segments, _TUBE_LINE_MM, 6, false)),
        'catheter',
        reference,
        1
      )
    )
  }
  return {
    dispose() {
      scene.clear()
      for (const item of made) item.dispose()
    }
  }
}

/** 正常の胸(明るさの基準を測る) */
const _NORMAL: ChestXraySpec = chestXraySpec({
  tube: { depth_mm: 220, tip_to_carina_mm: 40, right_mainstem: false },
  zones: [
    {
      side: null,
      aeration_permil: 1300,
      aerated_permil: 1000,
      ventilated: true,
      hyperinflated: false,
      pneumothorax_ml: 0
    }
  ],
  pleural_rise_ccm: [0, 0],
  opacity: 'none',
  shunt_permil: 0,
  nppv: false
})

/** レンダラーごとの明るさの基準(コンテキストが変わっても、同じ素材なら値は同じ) */
let _windowCenter: number | null = null

/**
 * 借りたレンダラーで 1 枚描く(同期。RendererLender.borrow の中で呼ぶ)。seed は粒の乱数(記録ごとに決める)。
 * 上の行から並べたグレーの画素(RADIOGRAPH_SIZE × RADIOGRAPH_SIZE)を返す
 */
export function renderRadiograph(
  renderer: WebGLRenderer,
  assets: Assets,
  chest: ChestView,
  seed: number
): Uint8Array {
  const xray = new XrayRenderer(renderer, RADIOGRAPH_PARAMS)
  try {
    if (!xray.capabilities.ok) throw new Error(xray.capabilities.reason)
    xray.invert = true
    xray.setView({ lao: 0, cranial: 0 }, _center())
    if (_windowCenter === null) {
      const normal = _build(xray, assets, _NORMAL)
      _windowCenter = xray.calibrateExposure() * _EXPOSURE_SHIFT
      normal.dispose()
    }
    xray.params = { ...xray.params, windowCenter: _windowCenter }
    const built = _build(xray, assets, chestXraySpec(chest))
    try {
      return xray.capture(0, seed)
    } finally {
      built.dispose()
    }
  } finally {
    xray.dispose()
  }
}

/** グレーの画素を、画像の URL(JPEG の data URL)にする */
export function pixelsToDataUrl(gray: Uint8Array, size = RADIOGRAPH_SIZE): string {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const context = canvas.getContext('2d')
  if (!context) throw new Error('2d context')
  const image = context.createImageData(size, size)
  for (let i = 0; i < size * size; i++) {
    const v = gray[i]!
    image.data[i * 4] = image.data[i * 4 + 1] = image.data[i * 4 + 2] = v
    image.data[i * 4 + 3] = 255
  }
  context.putImageData(image, 0, 0)
  return canvas.toDataURL('image/jpeg', 0.9)
}

export type { Assets as RadiographAssets, Side as RadiographSide }
