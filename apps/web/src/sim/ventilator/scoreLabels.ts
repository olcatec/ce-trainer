/**
 * 採点の項目の名前と、目標の値の見せ方(単位をコアの整数から画面の単位へ)。
 * 目標の名前は rubric.ts の RUBRIC_TARGETS と同じ(単体テストが全部あることを確かめる)
 */
import type { MessageKey } from '@/i18n'
import { SITE_LABELS } from '@/components/ventilator/bedsideFormat'

/** 目標の名前・単位・割る数・小数の桁 */
export const TARGET_SPECS: Record<
  string,
  { label: MessageKey; unit: string; divisor: number; digits: number }
> = {
  vt_per_pbw_dmlpkg: {
    label: '1 回換気量(予測体重あたり)',
    unit: 'mL/kg',
    divisor: 10,
    digits: 1
  },
  total_peep_ccm: { label: '総 PEEP', unit: 'cmH2O', divisor: 100, digits: 1 },
  ph_milli: { label: 'pH', unit: '', divisor: 1000, digits: 2 },
  paco2_dmmhg: { label: 'PaCO2', unit: 'mmHg', divisor: 10, digits: 0 },
  pao2_dmmhg: { label: 'PaO2', unit: 'mmHg', divisor: 10, digits: 0 },
  spo2_permil: { label: 'SpO2', unit: '%', divisor: 10, digits: 0 },
  aprv_release_end_pct: {
    label: 'APRV の圧開放の終わりの流量(ピークに対する割合)',
    unit: '%',
    divisor: 1,
    digits: 0
  },
  plateau_max_ccm: { label: 'プラトー圧', unit: 'cmH2O', divisor: 100, digits: 1 },
  driving_max_ccm: { label: '駆動圧', unit: 'cmH2O', divisor: 100, digits: 1 },
  intrinsic_peep_max_ccm: { label: '内因性 PEEP', unit: 'cmH2O', divisor: 100, digits: 1 },
  peak_max_ccm: { label: 'ピーク圧', unit: 'cmH2O', divisor: 100, digits: 1 },
  fio2_max_pct: { label: '酸素濃度', unit: '%', divisor: 1, digits: 0 },
  map_min_mmhg: { label: '平均血圧', unit: 'mmHg', divisor: 1, digits: 0 },
  sync_index_max_permil: { label: '非同調指数', unit: '%', divisor: 10, digits: 1 },
  nppv_patient_leak_max_mlpm: {
    label: 'NPPV の患者リーク',
    unit: 'L/min',
    divisor: 1000,
    digits: 0
  },
  rsbi_max: { label: '浅速換気指数(RSBI)', unit: '', divisor: 1, digits: 0 }
}

/** 目標の値を画面の単位で(知らない目標はそのまま) */
export function formatTargetValue(name: string, value: number): string {
  const spec = TARGET_SPECS[name]
  if (!spec) return String(value)
  const raw = (value / spec.divisor).toFixed(spec.digits)
  // 0 をわずかに下回る値(総 PEEP の -0.3 cmH2O など)を「-0」と出さない
  const text = Number(raw) === 0 ? (0).toFixed(spec.digits) : raw
  return spec.unit ? `${text} ${spec.unit}` : text
}

/** 点検・直す箇所の名前(コアの `Site`)。表は点検の区画と同じ 1 つだけ */
export { SITE_LABELS }
const _SITES: Record<string, MessageKey | undefined> = SITE_LABELS

/** 行うべき操作の名前(箇所・種類のあるものは前置き + 名前) */
const _SIMPLE_ACTIONS: Record<string, MessageKey> = {
  suction: '吸引',
  insp_hold: '吸気ホールド',
  exp_hold: '呼気ホールド',
  measure_p01: 'P0.1',
  draw_abg: '血液ガスを採る',
  xray: 'レントゲンを撮る',
  o2_boost: '酸素 100 %',
  answer_findings: '所見を答える'
}
const _PREFIXES: Record<string, MessageKey> = {
  examine: '診察',
  inspect: '点検',
  fix: '直す',
  report: '報告'
}
const _EXAMS: Record<string, MessageKey> = { auscultation: '聴診', chest_motion: '胸の動き' }

/** 行うべき操作の名前(前置きがあれば prefix) */
export function actionLabel(action: string): { label: MessageKey; prefix?: MessageKey } {
  const simple = _SIMPLE_ACTIONS[action]
  if (simple) return { label: simple }
  const [kind = '', target = ''] = action.split(':')
  const prefix = _PREFIXES[kind]
  const label = kind === 'examine' ? _EXAMS[target] : _SITES[target]
  if (prefix && label) return { prefix, label }
  return { label: prefix ?? '行うべき操作' }
}
