/**
 * 調整の画面(/cath/lab/)に並べる、レンダラーの数値と角度の候補。
 */
import { t } from '@/i18n'
import type { Approach, CatheterKind, RefluxSpec, VesselName } from '../aortaCore'
import type { CarmAngles } from '@/sim/shared/xray/carmCamera'
import type { ChannelName, XrayParams } from '@/sim/shared/xray/params'

export interface ParamControl {
  key: keyof XrayParams
  label: string
  min: number
  max: number
  step: number
}

export interface ParamGroup {
  title: string
  controls: ParamControl[]
}

/** 画像の大きさと C アームの幾何(size・sourceToIso・sourceToDetector)は、描き直しが要るのでここには出さない */
export const PARAM_GROUPS: ParamGroup[] = [
  {
    title: '減弱(1/mm)',
    controls: [
      { key: 'muIodine', label: '造影剤', min: 0.05, max: 0.8, step: 0.01 },
      { key: 'iodineCompression', label: t('造影の重なりの圧縮'), min: 0, max: 3, step: 0.1 },
      { key: 'muBone', label: '骨', min: 0.01, max: 0.12, step: 0.001 },
      { key: 'muSoft', label: '軟部', min: 0.004, max: 0.03, step: 0.0005 },
      { key: 'muCatheter', label: 'カテーテル', min: 0.05, max: 1, step: 0.01 }
    ]
  },
  {
    title: t('骨の影'),
    controls: [
      { key: 'boneSmoothing', label: t('骨の輪郭の平滑化'), min: 0, max: 1, step: 0.05 },
      { key: 'boneCompression', label: t('骨の厚みの圧縮（1/mm）'), min: 0, max: 0.2, step: 0.001 }
    ]
  },
  {
    title: '散乱とノイズ',
    controls: [
      { key: 'scatterRatio', label: '散乱のかすみ', min: 0, max: 1.5, step: 0.01 },
      { key: 'quantumNoise', label: '量子ノイズ', min: 0, max: 0.15, step: 0.001 },
      { key: 'readNoise', label: '読み出しノイズ', min: 0, max: 0.06, step: 0.0005 },
      { key: 'displayNoise', label: '表示の粒', min: 0, max: 0.04, step: 0.001 }
    ]
  },
  {
    title: 'ぼけと残像',
    controls: [
      { key: 'blurSigma', label: '検出器のぼけ(画素)', min: 0.3, max: 2.5, step: 0.05 },
      { key: 'lag', label: 'コマの残像', min: 0, max: 0.8, step: 0.01 },
      { key: 'sharpen', label: '輪郭の強調', min: 0, max: 3, step: 0.05 },
      { key: 'sharpenRadius', label: '輪郭の強調の幅(画素)', min: 1, max: 8, step: 0.1 },
      { key: 'sharpenCompression', label: t('強い輪郭の抑制'), min: 0, max: 100, step: 1 },
      { key: 'rangeCompression', label: '明暗の圧縮', min: 0, max: 1, step: 0.01 }
    ]
  },
  {
    title: '階調',
    controls: [
      { key: 'windowCenter', label: '明るさの基準(透過)', min: 0.005, max: 0.8, step: 0.005 },
      { key: 'windowContrast', label: 'コントラスト', min: 0.5, max: 6, step: 0.05 },
      { key: 'blackLevel', label: '黒の明るさ', min: 0, max: 0.5, step: 0.01 },
      { key: 'whiteLevel', label: '白の明るさ', min: 0.5, max: 1, step: 0.01 }
    ]
  },
  {
    title: '視野とふち',
    controls: [
      { key: 'fieldOfView', label: '視野(mm)', min: 120, max: 300, step: 5 },
      { key: 'collimator', label: 'コリメータの開き', min: 0.6, max: 1.05, step: 0.01 },
      { key: 'collimatorSoftness', label: 'ふちのぼけ', min: 0.002, max: 0.1, step: 0.002 },
      { key: 'vignette', label: '周辺の減光', min: 0, max: 1, step: 0.01 }
    ]
  }
]

export interface ViewPreset {
  label: string
  angles: CarmAngles
}

/** 標準の撮影の角度(左冠動脈・右冠動脈) */
export const VIEW_PRESETS: ViewPreset[] = [
  { label: 'AP', angles: { lao: 0, cranial: 0 } },
  { label: 'RAO 30 / CAU 25', angles: { lao: -30, cranial: -25 } },
  { label: 'RAO 30 / CRA 30', angles: { lao: -30, cranial: 30 } },
  { label: 'LAO 50 / CRA 30', angles: { lao: 50, cranial: 30 } },
  { label: 'LAO 45 / CAU 30', angles: { lao: 45, cranial: -30 } },
  { label: 'AP / CRA 35', angles: { lao: 0, cranial: 35 } },
  { label: 'LAO 50', angles: { lao: 50, cranial: 0 } },
  { label: 'RAO 30', angles: { lao: -30, cranial: 0 } }
]

/** カテーテルの種類(基本の 3 つ)。vessels は、かけられる冠動脈 */
export const CATHETER_KINDS: { value: CatheterKind; label: string; vessels: VesselName[] }[] = [
  { value: 'jl', label: 'JL(Judkins Left)', vessels: ['lca'] },
  { value: 'jr', label: 'JR(Judkins Right)', vessels: ['rca'] },
  { value: 'il', label: 'IL(Ikari Left)', vessels: ['lca', 'rca'] }
]

export const APPROACHES: { value: Approach; label: string }[] = [
  { value: 'femoral', label: '大腿動脈から' },
  { value: 'right_arm', label: '右腕(橈骨・上腕)から' },
  { value: 'left_arm', label: '左腕から' }
]

export const VESSELS: { value: VesselName; label: string }[] = [
  { value: 'lca', label: '左冠動脈' },
  { value: 'rca', label: '右冠動脈' }
]

export const CATHETER_SIZES = [3.5, 4, 4.5, 5]

export interface RefluxControl {
  key: keyof RefluxSpec
  label: string
  min: number
  max: number
  step: number
}

/** 注入と、カスプへの逆流の値(µL/秒 = 0.001 mL/秒) */
export const REFLUX_CONTROLS: RefluxControl[] = [
  { key: 'rate_ul_s', label: '注入の速さ(µL/秒)', min: 500, max: 6000, step: 50 },
  { key: 'duration_ms', label: '注入の長さ(ms)', min: 500, max: 5000, step: 100 },
  { key: 'flow_systole_ul_s', label: '冠血流・収縮期(µL/秒)', min: 200, max: 4000, step: 50 },
  { key: 'flow_diastole_ul_s', label: '冠血流・拡張期(µL/秒)', min: 200, max: 6000, step: 50 },
  { key: 'pool_volume_ul', label: 'カスプの容量(µL)', min: 500, max: 6000, step: 100 },
  { key: 'residual_per_beat', label: '1 拍の後に残る割合', min: 0.05, max: 0.9, step: 0.01 },
  { key: 'plume', label: '上行大動脈へ流れる強さ', min: 0, max: 1, step: 0.01 }
]

/** 表示の切り替え(確認用: 厚みの層をそのまま見る) */
export const DISPLAY_MODES: { value: ChannelName | 'normal'; label: string }[] = [
  { value: 'normal', label: 'ふつう(透視の画像)' },
  { value: 'iodine', label: '造影剤の厚み' },
  { value: 'bone', label: '骨の厚み' },
  { value: 'soft', label: '軟部の厚み(赤は負)' },
  { value: 'catheter', label: 'カテーテルの厚み' }
]

/** 貼り付けた設定を読む。知っている項目の数だけを取り出す(知らない項目・数でない値は捨てる) */
export function parseParams(text: string, base: XrayParams): XrayParams | null {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof data !== 'object' || data === null) return null
  const next = { ...base }
  const record = data as Record<string, unknown>
  for (const key of Object.keys(base) as (keyof XrayParams)[]) {
    const value = record[key]
    if (typeof value === 'number' && Number.isFinite(value)) next[key] = value
  }
  // 画像の大きさは、開いているレンダラーと変えられない
  next.size = base.size
  return next
}
