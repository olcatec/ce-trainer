/**
 * 病変のまわりの形(石灰化・潰瘍のくぼみ・血栓・解離のフラップと偽腔・側副血行路)の層。形はコアが作る(anatomy/feature.rs)。
 * - 石灰化: 骨の層。造影剤によらず、造影の前から写る
 * - 内腔(くぼみ・側副血行路): 届くまでの時間で、造影剤の流れのまま染まって流れ去る
 * - 欠損(血栓・フラップ): 借りた木の点の、いまの内腔の濃さを引く(内腔の中にあるので、負にはならない)
 * - 染まり: 入口の濃さを、流れ去る時定数の指数でならした濃さ(遅れて染まり、流れ去った後も残る)
 * - 止まった内腔(閉塞の手前): 同じくならした濃さのうち、内腔の濃さを超える分だけ
 */
import type { Scene } from 'three'
import { FEATURE_KIND } from '../lesionSpec'
import { POINT_STRIDE, VesselLayer } from '../xray/vesselLayer'
import { contrastReader, INLET_STEP_MS, type ContrastSources, type TestTree } from './testTree'

/** 入口の濃さ inlet(stepMs ごと)を、時定数 washoutMs の指数でならす(入口が一定なら、同じ濃さに落ち着く) */
export function stainCurve(inlet: Float32Array, stepMs: number, washoutMs: number): Float32Array {
  const out = new Float32Array(inlet.length)
  const keep = Math.exp(-stepMs / Math.max(washoutMs, 1))
  let value = 0
  for (let i = 0; i < inlet.length; i++) {
    value = value * keep + inlet[i]! * (1 - keep)
    out[i] = value
  }
  return out
}

export interface LesionLayer {
  /**
   * move は拡張末期の点(POINT_STRIDE ごと)をいまの位置にする関数。lumen は造影を入れた後の木の点(欠損が引く濃さ)。
   * sources は造影している冠動脈ごとの入口の濃さ
   */
  update(
    move: (base: Float32Array, out: Float32Array) => void,
    lumen: Float32Array,
    sources: ContrastSources,
    seconds: number
  ): void
  /** 区間の数(重さの目安) */
  segments: number
  dispose(): void
}

/**
 * 形の点の濃さを、点ごとの 5 番目の値に書く関数を作る(位置は書かない)。lumen は造影を入れた後の木の点
 * (欠損と止まった内腔が、その所の内腔の濃さを使う)
 */
export function createFeatureContrast(
  tree: TestTree,
  gain?: Float32Array
): (lumen: Float32Array, sources: ContrastSources, seconds: number, out: Float32Array) => void {
  const { features } = tree
  const base = features.points
  // 欠損が内腔から引く割合(コアの濃さは、借りた点の濃さを掛けた後の値)
  const level = features.density.map((density, i) => {
    const anchor = features.anchor[i]!
    return anchor >= 0 ? density / Math.max(tree.density[anchor]!, 1e-6) : density
  })
  // 内腔に結びつく造影だけを同じ係数で補正する。欠損は補正済みの内腔から直接引く。
  const density = features.density.map((v, i) => v * (gain?.[features.anchor[i]!] ?? 1))
  // 流れ去る時定数ごとの、ならした入口の濃さ(入口が変わったら作り直す)
  const curves = new Map<string, { inlet: Float32Array; curve: Float32Array }>()
  const curve = (side: number, inlet: Float32Array, washoutMs: number) => {
    const key = `${side}:${washoutMs}`
    let hit = curves.get(key)
    if (hit?.inlet !== inlet) {
      hit = { inlet, curve: stainCurve(inlet, INLET_STEP_MS, washoutMs) }
      curves.set(key, hit)
    }
    return hit.curve
  }
  return (lumen, sources, seconds, out) => {
    const readers = [sources.lca, sources.rca].map(s => (s ? contrastReader(s, seconds) : null))
    for (const f of features.list) {
      const source = f.side ? sources.rca : sources.lca
      const reader = readers[f.side]
      const lingering = f.kind === FEATURE_KIND.stain || f.kind === FEATURE_KIND.stagnant
      const stain =
        lingering && source
          ? contrastReader(
              { inlet: curve(f.side, source.inlet, f.washoutMs), flowTime: source.flowTime },
              seconds
            )
          : null
      for (let i = f.first; i < f.first + f.count; i++) {
        const arrival = base[i * POINT_STRIDE + 4]!
        const anchor = features.anchor[i]!
        const here = anchor >= 0 ? lumen[anchor * POINT_STRIDE + 4]! : 0
        let value = 0
        if (f.kind === FEATURE_KIND.calcium) value = features.density[i]!
        else if (f.kind === FEATURE_KIND.lumen) value = reader ? reader(arrival) * density[i]! : 0
        else if (f.kind === FEATURE_KIND.defect) value = -here * level[i]!
        else if (stain) {
          const lingered = stain(arrival) * density[i]!
          value = f.kind === FEATURE_KIND.stain ? lingered : Math.max(0, lingered - here)
        }
        out[i * POINT_STRIDE + 4] = value
      }
    }
  }
}

export function createLesionLayer(scene: Scene, tree: TestTree, gain: Float32Array): LesionLayer {
  const { features } = tree
  const calcium = features.list.filter(f => f.kind === FEATURE_KIND.calcium)
  const contrast = features.list.filter(f => f.kind !== FEATURE_KIND.calcium)
  const layers = [
    calcium.length ? new VesselLayer(calcium, 'bone') : null,
    contrast.length ? new VesselLayer(contrast, 'iodine') : null
  ].filter(layer => layer !== null)
  for (const layer of layers) scene.add(layer.mesh)
  const points = new Float32Array(features.points.length)
  const fill = createFeatureContrast(tree, gain)
  return {
    segments: layers.reduce((sum, layer) => sum + layer.segments, 0),
    update(move, lumen, sources, seconds) {
      if (!layers.length) return
      move(features.points, points)
      fill(lumen, sources, seconds, points)
      for (const layer of layers) layer.update(points)
    },
    dispose() {
      for (const layer of layers) {
        scene.remove(layer.mesh)
        layer.dispose()
      }
    }
  }
}
