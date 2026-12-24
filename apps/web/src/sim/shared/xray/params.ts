/**
 * X 線レンダラーの調整できる数値。既定の値は、実際の造影(ARCADE の 120 コマ)の質感の数値に合わせた
 * (docs/research/cath-cine-realism.md。2026-12-12)。
 * 厚みは mm、減弱は 1/mm。C アームの幾何は実機の目安(線源–アイソセンター 780 mm・線源–検出器 1150 mm)
 */
export interface XrayParams {
  /** 画像の 1 辺(画素) */
  size: number
  /** 線源からアイソセンターまで(mm) */
  sourceToIso: number
  /** 線源から検出器まで(mm) */
  sourceToDetector: number
  /** 検出器の視野の 1 辺(mm) */
  fieldOfView: number
  /** 減弱(1/mm): 造影剤で満ちた血管・骨・軟部・カテーテル */
  muIodine: number
  /** 周囲より厚い造影柱の圧縮係数（1/mm）。0 で無効。 */
  iodineCompression: number
  muBone: number
  /** 骨の投影厚だけにかける平滑化の割合（0〜1）と、厚みの圧縮係数（1/mm）。 */
  boneSmoothing: number
  boneCompression: number
  muSoft: number
  muCatheter: number
  /** 散乱のかすみの割合(一次線に対して) */
  scatterRatio: number
  /** 量子ノイズの強さ(大きいほど粒が粗い)と、読み出しノイズ。どちらも明るさの基準(windowCenter)に対する割合 */
  quantumNoise: number
  readNoise: number
  /** 検出器のぼけ(画素) */
  blurSigma: number
  /** コマの残像(0: なし〜1) */
  lag: number
  /** 輪郭の強調の強さと幅(画素。ぼかした画像との差を足すアンシャープマスク。実機の画像処理にあたる) */
  sharpen: number
  sharpenRadius: number
  /** 強い輪郭の強調を抑える係数。対数透過の差に掛ける。0 で従来の線形強調。 */
  sharpenCompression: number
  /**
   * 大きな明暗の差を縮める割合(0: なし〜1)。対数の値から、縮めてぼかした画像(幅およそ 2 cm)の明暗を
   * この割合だけ引く。実機の画像処理(ダイナミックレンジの圧縮)にあたり、細い構造は本来の濃さのまま残る
   */
  rangeCompression: number
  /** 表示の階調: 明るさの基準(対数の中心)とコントラスト */
  windowCenter: number
  windowContrast: number
  /** 表示の黒と白の明るさ(0〜1。実際の造影は、黒も白も飛ばない中ほどの帯に収まる) */
  blackLevel: number
  whiteLevel: number
  /** 表示の段の粒(0〜1 の明るさの標準偏差)。実際の造影は、画像処理の後の粒が明るさによらずほぼ一定 */
  displayNoise: number
  /** コリメータの開き(画像の半分に対する割合)と、ふちのぼけ */
  collimator: number
  collimatorSoftness: number
  /** 周辺の減光 */
  vignette: number
}

export const DEFAULT_PARAMS: XrayParams = {
  size: 512,
  sourceToIso: 780,
  sourceToDetector: 1150,
  fieldOfView: 160,
  muIodine: 0.23,
  iodineCompression: 0,
  muBone: 0.025,
  boneSmoothing: 0,
  boneCompression: 0,
  muSoft: 0.02,
  muCatheter: 0.35,
  scatterRatio: 0.55,
  quantumNoise: 0.026,
  readNoise: 0.02,
  blurSigma: 0.7,
  lag: 0.25,
  sharpen: 2,
  sharpenRadius: 1.6,
  sharpenCompression: 0,
  rangeCompression: 0.5,
  windowCenter: 0.17,
  windowContrast: 2.0,
  blackLevel: 0.22,
  whiteLevel: 0.93,
  displayNoise: 0.018,
  collimator: 1.04,
  collimatorSoftness: 0.02,
  vignette: 0.12
}

/** 厚みの描画先のチャンネル(R: 造影剤 × 通る長さ・G: 骨・B: 軟部・A: カテーテル) */
export const CHANNEL = {
  iodine: [1, 0, 0, 0],
  bone: [0, 1, 0, 0],
  soft: [0, 0, 1, 0],
  catheter: [0, 0, 0, 1]
} as const satisfies Record<string, readonly [number, number, number, number]>

export type ChannelName = keyof typeof CHANNEL
