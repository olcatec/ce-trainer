/** 所見の問いと選択肢。記録の画面と結果の画面で同じものを使う */
import type { MessageKey } from '@/i18n'
import type { Rhythm } from './metrics'

export interface RhythmQuestion<K extends keyof Rhythm = keyof Rhythm> {
  key: K
  label: MessageKey
  options: readonly { value: Rhythm[K]; label: MessageKey }[]
}

export const RHYTHM_QUESTIONS: readonly [
  RhythmQuestion<'sinus'>,
  RhythmQuestion<'av_conduction'>,
  RhythmQuestion<'intrinsic_ventricular'>,
  RhythmQuestion<'problem'>
] = [
  {
    key: 'sinus',
    label: '心房の調律',
    options: [
      { value: 'normal', label: '洞調律' },
      { value: 'bradycardia', label: '洞徐脈・洞停止' },
      { value: 'atrial_fibrillation', label: '心房細動' },
      { value: 'atrial_tachycardia', label: '心房頻拍' }
    ]
  },
  {
    key: 'av_conduction',
    label: '房室伝導',
    options: [
      { value: 'intact', label: 'あり' },
      { value: 'second_degree', label: '2 度房室ブロック' },
      { value: 'blocked', label: '完全房室ブロック' }
    ]
  },
  {
    key: 'intrinsic_ventricular',
    label: '刺激をやめたときの自己の心室の拍',
    options: [
      { value: 'present', label: '出る' },
      { value: 'absent', label: '出ない(ペースメーカー依存)' }
    ]
  },
  {
    key: 'problem',
    label: '機器・リードの問題',
    options: [
      { value: 'none', label: '異常なし' },
      { value: 'capture_failure', label: '閾値上昇・捕捉不全' },
      { value: 'undersensing', label: 'アンダーセンシング' },
      { value: 'oversensing', label: 'オーバーセンシング' },
      { value: 'lead_fracture', label: 'リード断線' },
      { value: 'insulation_failure', label: 'リード絶縁不良' },
      { value: 'battery_depletion', label: '電池の消耗' },
      { value: 'pmt', label: 'PMT(ペースメーカー起因性頻拍)' },
      { value: 'pacemaker_syndrome', label: 'ペースメーカー症候群' },
      { value: 'rnrvas', label: 'RNRVAS(反復性非リエントリー性室房同期)' }
    ]
  }
]

/** 選択肢の文言。見つからなければ null */
export function rhythmLabel<K extends keyof Rhythm>(key: K, value: Rhythm[K]): MessageKey | null {
  const question = RHYTHM_QUESTIONS.find(item => item.key === key) as RhythmQuestion<K> | undefined
  return question?.options.find(option => option.value === value)?.label ?? null
}
