/**
 * 「冠動脈を作って学ぶ」の病変の選択肢の文言(i18n のキー)。値と組み合わせの規則は調整の画面と同じ(lab/lesionControls.ts)
 */
import type { MessageKey } from '@/i18n'
import type { Calcification, Dissection, LesionSpec, Morphology } from '../lesionSpec'

export const KIND_LABELS: Record<LesionSpec['kind'], MessageKey> = {
  stenosis: '狭窄',
  acute_occlusion: '急性の閉塞',
  cto: 'CTO(慢性完全閉塞)'
}

export const MORPHOLOGY_LABELS: { value: Morphology; label: MessageKey }[] = [
  { value: 'smooth', label: '滑らか(I 型)' },
  { value: 'irregular', label: '不整(II 型)' },
  { value: 'ulcerated', label: '潰瘍' },
  { value: 'overhanging', label: '張り出した縁' },
  { value: 'multiple', label: '多発の不整(III 型)' }
]

export const CALCIFICATION_LABELS: { value: Calcification; label: MessageKey }[] = [
  { value: 'none', label: 'なし' },
  { value: 'mild', label: '中等度(動くと見える)' },
  { value: 'severe', label: '高度(tram track)' }
]

export const THROMBUS_LABELS: { value: number; label: MessageKey }[] = [
  { value: 0, label: 'なし' },
  { value: 1, label: '1 疑い(かすみ)' },
  { value: 2, label: '2 径の 1/2 以下' },
  { value: 3, label: '3 径の 1/2〜2 倍' },
  { value: 4, label: '4 径の 2 倍以上' },
  { value: 5, label: '5 閉塞' }
]

export const DISSECTION_LABELS: { value: Dissection | ''; label: MessageKey }[] = [
  { value: '', label: 'なし' },
  { value: 'nhlbi_a', label: 'NHLBI A 透亮線' },
  { value: 'nhlbi_b', label: 'NHLBI B 二重の内腔' },
  { value: 'nhlbi_c', label: 'NHLBI C 外への残り' },
  { value: 'nhlbi_d', label: 'NHLBI D らせん' },
  { value: 'nhlbi_e', label: 'NHLBI E 残る欠損' },
  { value: 'nhlbi_f', label: 'NHLBI F 閉塞' },
  { value: 'scad1', label: 'SCAD 1 複数の内腔' },
  { value: 'scad2a', label: 'SCAD 2A 長い狭窄' },
  { value: 'scad2b', label: 'SCAD 2B 先まで' },
  { value: 'scad3', label: 'SCAD 3 限局' },
  { value: 'scad4', label: 'SCAD 4 閉塞' }
]
