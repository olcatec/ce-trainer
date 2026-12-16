/**
 * 結果の画面の文(計算の選択肢の値・終えたときの指標の表・終えた後の胸部の状態の要約)。
 * 胸部の画像はまだ無いので、chest_view を文にまとめる(判定の閾値はコアの chest_view.rs のまま)
 */
import type { MessageKey, Translate } from '@/i18n'
import type { ChestView } from './questionTypes'
import { metricNumber } from './rubric'
import type { Metrics } from './types'

/** 計算の問いの値(表示の刻みの整数)を、小数の桁と単位を付けて */
export function formatChoiceValue(value: number, scale: number | null, unit?: string): string {
  const digits = scale ?? 0
  const text = (value / 10 ** digits).toFixed(digits)
  return unit ? `${text} ${unit}` : text
}

interface MetricRow {
  label: MessageKey
  path: string
  divisor: number
  digits: number
  unit: string
}

/** 終えたときの主な指標(PaCO2・pH・SpO2 は先読みの落ち着いた値) */
const _ROWS: readonly MetricRow[] = [
  {
    label: '落ち着いた PaCO2',
    path: 'gas.settled_paco2_dmmhg',
    divisor: 10,
    digits: 0,
    unit: 'mmHg'
  },
  { label: '落ち着いた pH', path: 'gas.settled_ph_milli', divisor: 1000, digits: 2, unit: '' },
  { label: '落ち着いた SpO2', path: 'gas.settled_spo2_permil', divisor: 10, digits: 0, unit: '%' },
  { label: '終えたときの PaO2', path: 'gas.last_pao2_dmmhg', divisor: 10, digits: 0, unit: 'mmHg' },
  { label: '酸素濃度', path: 'gas.last_fio2_pct', divisor: 1, digits: 0, unit: '%' },
  {
    label: '1 回換気量(予測体重あたり)',
    path: 'protection.last.vt_per_pbw_dmlpkg',
    divisor: 10,
    digits: 1,
    unit: 'mL/kg'
  },
  {
    label: 'プラトー圧',
    path: 'protection.last.plateau_ccm',
    divisor: 100,
    digits: 0,
    unit: 'cmH2O'
  },
  { label: '駆動圧', path: 'protection.last.driving_ccm', divisor: 100, digits: 0, unit: 'cmH2O' },
  {
    label: '総 PEEP',
    path: 'protection.last.total_peep_ccm',
    divisor: 100,
    digits: 0,
    unit: 'cmH2O'
  },
  { label: 'ピーク圧', path: 'protection.last.peak_ccm', divisor: 100, digits: 0, unit: 'cmH2O' },
  { label: '非同調指数', path: 'sync.last_index_permil', divisor: 10, digits: 1, unit: '%' }
]

/** 指標の表(値の無い行は出さない) */
export function metricRows(metrics: Metrics, t: Translate): { label: string; value: string }[] {
  return _ROWS.flatMap(row => {
    const value = metricNumber(metrics, row.path)
    if (value === null) return []
    const raw = (value / row.divisor).toFixed(row.digits)
    // 0 をわずかに下回る値を「-0」と出さない
    const text = Number(raw) === 0 ? (0).toFixed(row.digits) : raw
    return [{ label: t(row.label), value: row.unit ? `${text} ${row.unit}` : text }]
  })
}

const _OPACITY: Record<ChestView['opacity'], MessageKey> = {
  none: '陰影: なし',
  diffuse_bilateral: '陰影: 両側のびまん性',
  perihilar: '陰影: 肺門の周り'
}

/** 終えた後の胸部の状態の要約(1 行ずつ) */
export function chestLines(chest: ChestView, t: Translate): string[] {
  const lines: string[] = []
  if (chest.nppv) lines.push(t('マスクで換気(気管チューブなし)'))
  if (chest.tube) {
    const { tip_to_carina_mm: mm, depth_mm: depthMm } = chest.tube
    const depth = (depthMm / 10).toFixed(1)
    lines.push(
      mm >= 0
        ? t('気管チューブの先: 気管分岐部の {mm} mm 上(口角 {depth} cm)', { mm, depth })
        : t('気管チューブの先: 気管分岐部を {mm} mm 越えている(口角 {depth} cm)', {
            mm: -mm,
            depth
          })
    )
    if (chest.tube.right_mainstem) lines.push(t('チューブの先が右の主気管支に入っています'))
  }
  for (const zone of chest.zones) {
    const side = zone.side === 'right' ? t('右肺') : zone.side === 'left' ? t('左肺') : t('肺')
    const notes = [
      t('含気 {percent} %', { percent: Math.round(zone.aerated_permil / 10) }),
      ...(zone.hyperinflated ? [t('過膨張')] : []),
      ...(zone.ventilated ? [] : [t('換気されていない')]),
      ...(zone.pneumothorax_ml > 0 ? [t('気胸 {ml} mL', { ml: zone.pneumothorax_ml })] : [])
    ]
    lines.push(`${side}: ${notes.join('・')}`)
  }
  lines.push(t(_OPACITY[chest.opacity]))
  return lines
}
