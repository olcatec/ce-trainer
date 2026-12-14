/**
 * 胸部の状態の写し(コアの ChestView。撮った時点の記録 `chest_record` か、終えた後の `chest_view`)から、
 * レントゲンの絵の数値を決める(純粋な関数。描くのは chestRadiograph.ts)。心臓の形(心カテの冠動脈の木)には頼らない。
 *
 * 見え方の根拠(複数の資料の共通の所。出典は docs/specs/ventilator-screen.md「レントゲン」):
 * - チューブの先は気管分岐部の上 3〜5 cm が目安。分岐部を越えると右の主気管支に入りやすい(右は太く、まっすぐ下る)。
 * - 片肺挿管で換気されない側は、吸収性の無気肺で透過性が下がり、容積が減る(横隔膜が上がり、縦隔がその側へ寄る)。
 * - 気胸は、臓側胸膜の線の外に肺紋理の無い透過性の高い所ができる。緊張性では縦隔が反対側へ寄り、その側の横隔膜が下がる。
 * - ARDS は両側のびまん性の陰影(背側・下肺に強い)。心原性の肺水腫は肺門の周りに強く、末梢は保たれる(蝶形)。
 * - 過膨張は横隔膜が低く平らになり、肺が黒く見える。
 * 数値の対応(含気・シャントからどれだけ白くするか、どれだけ動かすか)は【推定】。判定の閾値はコア(chest_view.rs)のまま
 */
import type { ChestView } from '../questionTypes'

/** 肺の空気の割合(力を抜いたときの量で 82 %。肺の密度は軟部の 2 割ほど。心カテの胸部の背景と同じ値) */
export const AIR_FRACTION = 0.82
/** 絵の基準にする含気(力を抜いたときの量に対する千分率)。吸気の終わりに撮る正常の肺がおよそこの値 */
export const REFERENCE_AERATION_PERMIL = 1300
/** 片側の肺の、力を抜いたときの気体の量(mL)【推定: 成人の FRC の半分】 */
export const SIDE_GAS_ML = 1200

export type OpacityPattern = 'none' | 'diffuse' | 'perihilar' | 'basal'

export interface SideSpec {
  /** 肺の 1 mm あたりの空気の割合(0〜1)。軟部の厚みから引く */
  air: number
  /** 気胸で肺が肺門へ縮む割合(1: 縮まない) */
  scale: number
  /** 横隔膜の下がり(mm。尾側が正・上がると負)。ドームの頂ほど大きく動く */
  diaphragmMm: number
  /** 陰影の強さ(0〜1: その所の空気を軟部に戻す割合の最大) */
  opacity: number
}

export interface ChestXraySpec {
  right: SideSpec
  left: SideSpec
  /** 縦隔(心臓の影・気管)の横の偏り(mm。患者の左が正) */
  mediastinumShiftMm: number
  pattern: OpacityPattern
  /** チューブの先から気管分岐部までの距離(mm。負は分岐部を越えて右の主気管支へ)。チューブが無ければ null */
  tube: { tipToCarinaMm: number } | null
  /** NPPV(チューブは無い) */
  nppv: boolean
}

type Zone = ChestView['zones'][number]

function _clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** 含気(千分率)から、肺の 1 mm あたりの空気の割合(気体 ÷(気体+組織)。組織は力を抜いたときの 18 %) */
export function airFraction(aerationPermil: number): number {
  const gas = (AIR_FRACTION * Math.max(0, aerationPermil)) / 1000
  return gas / (gas + (1 - AIR_FRACTION))
}

/** 含気から、横隔膜の下がり(mm)。肺の大きさ(組織+気体)を基準の含気と比べる【推定: 1 割で 12 mm】 */
export function diaphragmShiftMm(aerationPermil: number): number {
  const size = (a: number) => 1 - AIR_FRACTION + (AIR_FRACTION * a) / 1000
  return _clamp((size(aerationPermil) / size(REFERENCE_AERATION_PERMIL) - 1) * 120, -40, 35)
}

function _side(chest: ChestView, side: 'right' | 'left'): Zone | null {
  return chest.zones.find(zone => zone.side === side) ?? chest.zones[0] ?? null
}

function _pattern(chest: ChestView, nonAerated: number): OpacityPattern {
  if (chest.opacity === 'diffuse_bilateral') return 'diffuse'
  if (chest.opacity === 'perihilar') return 'perihilar'
  // 陰影の型が無くても、つぶれた所が多ければ下肺(背側)の無気肺として描く
  return nonAerated >= 0.08 ? 'basal' : 'none'
}

export function chestXraySpec(chest: ChestView): ChestXraySpec {
  const zones = { right: _side(chest, 'right'), left: _side(chest, 'left') }
  const nonAerated = (zone: Zone | null) => (zone ? 1 - zone.aerated_permil / 1000 : 0)
  // 陰影の型は症例の型。換気される側のつぶれ方で強さを決める
  const ventilated = chest.zones.filter(zone => zone.ventilated)
  const meanNon =
    ventilated.length > 0
      ? ventilated.reduce((sum, zone) => sum + nonAerated(zone), 0) / ventilated.length
      : 0
  const pattern = _pattern(chest, meanNon)
  const shunt = chest.shunt_permil / 1000
  const strength =
    pattern === 'diffuse' || pattern === 'perihilar'
      ? _clamp(0.35 + shunt * 1.8 + meanNon, 0, 0.95)
      : pattern === 'basal'
        ? _clamp(meanNon * 2, 0, 0.9)
        : 0
  let shift = 0
  const sides = {} as Record<'right' | 'left', SideSpec>
  for (const name of ['right', 'left'] as const) {
    const zone = zones[name]
    // 患者の左が正: 右の変化で縦隔が右へ寄るのは負
    const toward = name === 'left' ? 1 : -1
    if (!zone) {
      sides[name] = { air: AIR_FRACTION, scale: 1, diaphragmMm: 0, opacity: 0 }
      continue
    }
    let air = airFraction(zone.aeration_permil)
    let diaphragm = diaphragmShiftMm(zone.aeration_permil)
    let opacity = strength
    if (!zone.ventilated) {
      // 換気されない側: つぶれた分より多めに空気を抜き(吸収性の無気肺で、残る肺も含気が減る)、容積が減る【推定: つぶれた割合の 1.5 倍・すべてつぶれて 40 mm 上がる・25 mm 寄る】
      const collapsed = nonAerated(zone)
      air *= Math.max(0.1, 1 - 1.5 * collapsed)
      diaphragm -= collapsed * 40
      shift += toward * collapsed * 25
      opacity = 0
    }
    // 気胸: 胸腔の空気の分だけ肺が肺門へ縮む(正面の面積で、肺の取り分)
    const lungMl = (SIDE_GAS_ML * Math.max(zone.aeration_permil, 200)) / 1000
    const scale = zone.pneumothorax_ml > 0 ? Math.sqrt(lungMl / (lungMl + zone.pneumothorax_ml)) : 1
    // 緊張: その側の胸腔内圧の上がりで、縦隔が反対側へ寄り、横隔膜が下がる【推定: 1 cmH2O で 3 mm・2 mm、最大 25 mm】
    const rise = (chest.pleural_rise_ccm[name === 'right' ? 0 : 1] ?? 0) / 100
    if (rise > 0) {
      shift -= toward * Math.min(25, rise * 3)
      diaphragm += Math.min(20, rise * 2)
    }
    sides[name] = { air, scale, diaphragmMm: _clamp(diaphragm, -50, 40), opacity }
  }
  return {
    right: sides.right,
    left: sides.left,
    mediastinumShiftMm: _clamp(shift, -30, 30),
    pattern,
    tube: chest.tube ? { tipToCarinaMm: chest.tube.tip_to_carina_mm } : null,
    nppv: chest.nppv
  }
}
