/**
 * ペースメーカークイック判定の答え: 症例ごとの「現象」と「対処」、まぎらわしい組み、選択肢の作り方。
 * 2026-12-17 オーナー決定: 現象は症例ごと(全症例を出題)・設問は現象+対処・選択肢は難易度で 3 / 4 / 6。
 * シナリオの YAML はコアが知らない項目を断るので、caseCategories.ts と同じくここに表で持つ。
 * 症例を足したら、ここにも足す(単体テストが、すべての YAML が表にあることを確かめる)。
 * 文言は各症例の debrief.explanation から起こした(公開の前にオーナーが監修する)
 */
import type { Difficulty } from '@/gamification/difficulty'
import type { MessageKey } from '@/i18n'
import type { PacemakerCategory } from '../caseCategories'

export const PHENOMENA = {
  // 伝導・徐脈
  complete_av_block: { label: '完全房室ブロック', group: 'conduction' },
  av_block_2to1: { label: '2:1 房室ブロック', group: 'conduction' },
  wenckebach: { label: 'Wenckebach 型の 2 度房室ブロック', group: 'conduction' },
  mobitz2: { label: 'Mobitz II 型の 2 度房室ブロック', group: 'conduction' },
  aai_av_block: { label: 'AAI で出てきた房室ブロック', group: 'conduction' },
  sinus_bradycardia: { label: '洞徐脈(洞不全症候群)', group: 'conduction' },
  sinus_arrest: { label: '洞停止(洞不全症候群)', group: 'conduction' },
  slow_af: { label: '徐脈性心房細動', group: 'conduction' },
  // リード・電池
  threshold_rise: { label: '閾値の上昇・捕捉不全', group: 'lead' },
  dislodgement: { label: 'リードの位置ずれ', group: 'lead' },
  lead_fracture: { label: 'リード断線', group: 'lead' },
  insulation_failure: { label: 'リード絶縁不良', group: 'lead' },
  battery_eri: { label: '電池の消耗(ERI)', group: 'lead' },
  // センシング
  a_undersensing: { label: '心房のアンダーセンシング', group: 'sensing' },
  v_undersensing: { label: '心室のアンダーセンシング', group: 'sensing' },
  t_wave_oversensing: { label: 'T 波のオーバーセンシング', group: 'sensing' },
  far_field_oversensing: { label: '遠隔 R 波のオーバーセンシング', group: 'sensing' },
  crosstalk: { label: 'クロストーク(セーフティペーシング)', group: 'sensing' },
  // 機能・設定
  pmt: { label: 'PMT(ペースメーカー起因性頻拍)', group: 'function' },
  pacemaker_syndrome: { label: 'ペースメーカー症候群', group: 'function' },
  mode_switch: { label: '心房頻拍でのモードスイッチ', group: 'function' },
  chronotropic_incompetence: { label: '変時性不全', group: 'function' },
  fusion: { label: 'フュージョン', group: 'function' },
  upper_rate_behavior: { label: '上限レートの動作(PM Wenckebach)', group: 'function' },
  av_search: { label: 'AV 延長サーチの動作', group: 'function' },
  atrial_priority: { label: '心房優先(心室ペーシング抑制)の動作', group: 'function' },
  af_tracking: { label: 'モードスイッチ OFF での心房細動の追従', group: 'function' }
} as const satisfies Record<string, { label: MessageKey; group: PacemakerCategory }>

export type PhenomenonId = keyof typeof PHENOMENA

export const ACTIONS = {
  keep_settings: '機器は正しく動いている。設定は変えない',
  brief_threshold_test: '補充調律が遅い・無いので、閾値テストは捕捉が切れたらすぐ止める',
  report_progression: '完全房室ブロックへ進みやすいので医師へ報告する',
  program_ddd: '医師へ報告し、指示で DDD に変える',
  raise_output: '医師の指示で出力(電圧・パルス幅)を上げ、報告する',
  reposition_lead: '胸部 X 線とリードの再留置の検討のため、医師へ報告する',
  replace_lead: 'リードの交換の検討のため、急いで医師へ報告する',
  replace_generator: '本体(電池)の交換を、医師と早めに予定する',
  raise_sensitivity: '医師の指示で感度を上げる(数値を下げる)',
  lower_sensitivity: '医師の指示で心室の感度を鈍くする(数値を上げる)か、心室の不応期を延ばす',
  extend_pvab: '医師の指示で心室の後の心房ブランキング(PVAB)を延ばす',
  lower_a_output: '医師の指示で心房の出力を下げるか、心室の感度を鈍くする',
  extend_pvarp: 'マグネットで止め、医師の指示で PVARP を延ばす',
  lower_rate: '医師の指示で下限レートを下げて自己の調律を出し、二腔への変更も検討する',
  rate_response_on: '医師の指示でレート応答を入れる',
  mode_switch_on: '医師の指示でオートモードスイッチを入れる(または DDI に変える)'
} as const satisfies Record<string, MessageKey>

export type ActionId = keyof typeof ACTIONS

export interface QuickAnswer {
  phenomenon: PhenomenonId
  action: ActionId
}

/** 症例ごとの正解(現象・対処) */
export const QUICK_ANSWERS: Readonly<Record<string, QuickAnswer>> = {
  'pm-001': { phenomenon: 'complete_av_block', action: 'brief_threshold_test' },
  'pm-002': { phenomenon: 'sinus_bradycardia', action: 'keep_settings' },
  'pm-003': { phenomenon: 'complete_av_block', action: 'brief_threshold_test' },
  'pm-004': { phenomenon: 'slow_af', action: 'keep_settings' },
  'pm-005': { phenomenon: 'av_block_2to1', action: 'report_progression' },
  'pm-006': { phenomenon: 'wenckebach', action: 'keep_settings' },
  'pm-007': { phenomenon: 'sinus_arrest', action: 'keep_settings' },
  'pm-008': { phenomenon: 'threshold_rise', action: 'raise_output' },
  'pm-009': { phenomenon: 'dislodgement', action: 'reposition_lead' },
  'pm-010': { phenomenon: 'lead_fracture', action: 'replace_lead' },
  'pm-011': { phenomenon: 'insulation_failure', action: 'replace_lead' },
  'pm-012': { phenomenon: 'a_undersensing', action: 'raise_sensitivity' },
  'pm-013': { phenomenon: 'v_undersensing', action: 'raise_sensitivity' },
  'pm-014': { phenomenon: 't_wave_oversensing', action: 'lower_sensitivity' },
  'pm-015': { phenomenon: 'far_field_oversensing', action: 'extend_pvab' },
  'pm-016': { phenomenon: 'pmt', action: 'extend_pvarp' },
  'pm-017': { phenomenon: 'battery_eri', action: 'replace_generator' },
  'pm-018': { phenomenon: 'pacemaker_syndrome', action: 'lower_rate' },
  'pm-019': { phenomenon: 'mode_switch', action: 'keep_settings' },
  'pm-020': { phenomenon: 'chronotropic_incompetence', action: 'rate_response_on' },
  'pm-021': { phenomenon: 'fusion', action: 'keep_settings' },
  'pm-022': { phenomenon: 'upper_rate_behavior', action: 'keep_settings' },
  'pm-023': { phenomenon: 'threshold_rise', action: 'raise_output' },
  'pm-024': { phenomenon: 'av_search', action: 'keep_settings' },
  'pm-025': { phenomenon: 'atrial_priority', action: 'keep_settings' },
  'pm-026': { phenomenon: 'aai_av_block', action: 'program_ddd' },
  'pm-027': { phenomenon: 'mobitz2', action: 'report_progression' },
  'pm-028': { phenomenon: 'af_tracking', action: 'mode_switch_on' },
  'pm-029': { phenomenon: 'crosstalk', action: 'lower_a_output' }
}

/** まぎらわしい現象の組み(不正解はまずここから取る) */
export const SIMILAR_PHENOMENA: readonly (readonly PhenomenonId[])[] = [
  ['complete_av_block', 'av_block_2to1', 'wenckebach', 'mobitz2', 'aai_av_block'],
  ['sinus_bradycardia', 'sinus_arrest', 'chronotropic_incompetence', 'slow_af'],
  ['threshold_rise', 'dislodgement', 'lead_fracture', 'insulation_failure', 'battery_eri'],
  ['a_undersensing', 'v_undersensing', 't_wave_oversensing', 'far_field_oversensing'],
  ['t_wave_oversensing', 'far_field_oversensing', 'crosstalk'],
  ['pmt', 'upper_rate_behavior', 'mode_switch', 'af_tracking'],
  ['fusion', 'threshold_rise', 'v_undersensing'],
  ['av_search', 'atrial_priority', 'wenckebach', 'mobitz2', 'fusion'],
  ['pacemaker_syndrome', 'pmt', 'complete_av_block'],
  ['far_field_oversensing', 'mode_switch', 'af_tracking']
]

/** まぎらわしい対処の組み */
export const SIMILAR_ACTIONS: readonly (readonly ActionId[])[] = [
  ['raise_output', 'reposition_lead', 'replace_lead', 'replace_generator'],
  ['raise_sensitivity', 'lower_sensitivity', 'extend_pvab', 'lower_a_output'],
  ['extend_pvarp', 'mode_switch_on', 'rate_response_on', 'lower_rate', 'keep_settings'],
  ['keep_settings', 'brief_threshold_test', 'report_progression', 'program_ddd']
]

/** 難易度ごとの選択肢の数(初級 3・中級 4・上級 6) */
export const CHOICE_COUNT: Record<Difficulty, number> = { 1: 3, 2: 4, 3: 6 }

export interface QuickChoices {
  answer: QuickAnswer
  phenomena: PhenomenonId[]
  actions: ActionId[]
}

/** 0 以上 1 未満の乱数(テストでは決まった並びを渡す) */
export type Random = () => number

function _shuffle<T>(items: readonly T[], random: Random): T[] {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[result[i], result[j]] = [result[j]!, result[i]!]
  }
  return result
}

/**
 * 正解と、まぎらわしいものから先に取った不正解を、count 個にして混ぜる。
 * 不正解は 1) 正解と同じ組み 2) 同じまとまり 3) 残り全部 の順に、それぞれの中は乱数で選ぶ
 */
function _pick<T extends string>(
  correct: T,
  all: readonly T[],
  similar: readonly (readonly T[])[],
  sameGroup: (id: T) => boolean,
  count: number,
  random: Random
): T[] {
  const chosen = new Set<T>([correct])
  const tiers = [
    similar.filter(group => group.includes(correct)).flat(),
    all.filter(sameGroup),
    all
  ]
  for (const tier of tiers) {
    for (const id of _shuffle(tier, random)) {
      if (chosen.size >= count) break
      chosen.add(id)
    }
  }
  return _shuffle([...chosen], random)
}

/** 症例の正解(表に無ければ null) */
export const quickAnswerOf = (caseId: string): QuickAnswer | null => QUICK_ANSWERS[caseId] ?? null

/** 現象と対処の選択肢を作る。数は難易度で決まる */
export function quickChoices(
  caseId: string,
  difficulty: Difficulty,
  random: Random = Math.random
): QuickChoices {
  const answer = quickAnswerOf(caseId)
  if (!answer) throw new Error(`クイック判定の答えがありません: ${caseId}`)
  const count = CHOICE_COUNT[difficulty]
  const phenomenonIds = Object.keys(PHENOMENA) as PhenomenonId[]
  const group = PHENOMENA[answer.phenomenon].group
  const phenomena = _pick(
    answer.phenomenon,
    phenomenonIds,
    SIMILAR_PHENOMENA,
    id => PHENOMENA[id].group === group,
    count,
    random
  )
  const actions = _pick(
    answer.action,
    Object.keys(ACTIONS) as ActionId[],
    SIMILAR_ACTIONS,
    () => false,
    count,
    random
  )
  return { answer, phenomena, actions }
}

export const phenomenonLabel = (id: PhenomenonId): MessageKey => PHENOMENA[id].label
export const actionLabel = (id: ActionId): MessageKey => ACTIONS[id]
