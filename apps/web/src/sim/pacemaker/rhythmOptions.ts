/** 自己調律の所見の問いと選択肢。記録の画面と結果の画面で同じものを使う */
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
  RhythmQuestion<'intrinsic_ventricular'>
] = [
  {
    key: 'sinus',
    label: '洞結節のレート',
    options: [
      { value: 'normal', label: '60 /分以上' },
      { value: 'bradycardia', label: '徐脈(60 /分未満)' }
    ]
  },
  {
    key: 'av_conduction',
    label: '房室伝導',
    options: [
      { value: 'intact', label: 'あり' },
      { value: 'blocked', label: 'なし(完全房室ブロック)' }
    ]
  },
  {
    key: 'intrinsic_ventricular',
    label: '刺激をやめたときの自己の心室の拍',
    options: [
      { value: 'present', label: '出る' },
      { value: 'absent', label: '出ない(ペースメーカー依存)' }
    ]
  }
]

/** 選択肢の文言。見つからなければ null */
export function rhythmLabel<K extends keyof Rhythm>(key: K, value: Rhythm[K]): MessageKey | null {
  const question = RHYTHM_QUESTIONS.find(item => item.key === key) as RhythmQuestion<K> | undefined
  return question?.options.find(option => option.value === value)?.label ?? null
}
