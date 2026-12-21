/**
 * ペースメーカークイック判定の答え: 症例ごとの「現象」と「対処」、まぎらわしい組み、選択肢の作り方。
 * 2026-12-17 オーナー決定: 現象は症例ごと(全症例を出題)・設問は現象+対処・選択肢は難易度で 3 / 4 / 5(2026-12-21 に上級を 6 から 5 へ減らした)。
 * シナリオの YAML はコアが知らない項目を断るので、caseCategories.ts と同じくここに表で持つ。
 * 症例を足したら、ここにも足す(単体テストが、すべての YAML が表にあることを確かめる)。
 * 文言は各症例の debrief.explanation から起こした(公開の前にオーナーが監修する)。
 * 2026-12-17 に医学的レビューで直した(用語・対処の重なり・症例で同じく正しい不正解を NOT_WRONG で外す)
 * 2026-12-20 に main の症例 pm-030〜037 を足した(オーナー決定: 答えを作って出題する)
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
  aai_av_block: {
    label: 'AAI で出てきた Wenckebach 型ブロック(モードが合わない)',
    group: 'conduction'
  },
  sick_sinus: { label: '洞不全症候群', group: 'conduction' },
  sinus_arrest: { label: '洞停止', group: 'conduction' },
  slow_af: { label: '徐脈性心房細動', group: 'conduction' },
  // リード・電池
  threshold_rise: { label: '閾値の上昇(安全域の不足)', group: 'lead' },
  dislodgement: { label: 'リードの位置ずれ', group: 'lead' },
  lead_fracture: { label: 'リード断線', group: 'lead' },
  insulation_failure: { label: 'リード絶縁不良', group: 'lead' },
  battery_eri: { label: '電池の消耗(ERI)', group: 'lead' },
  // センシング
  a_undersensing: { label: '心房のアンダーセンシング', group: 'sensing' },
  v_undersensing: { label: '心室のアンダーセンシング', group: 'sensing' },
  t_wave_oversensing: { label: 'T 波のオーバーセンシング', group: 'sensing' },
  far_field_oversensing: {
    label: '遠隔 R 波(ファーフィールド R 波)のオーバーセンシング',
    group: 'sensing'
  },
  crosstalk: { label: 'クロストーク(心房の刺激を心室が感知)', group: 'sensing' },
  // 機能・設定
  pmt: { label: 'PMT(ペースメーカー起因性頻拍)', group: 'function' },
  pacemaker_syndrome: {
    label: 'VVI での室房伝導(ペースメーカー症候群の原因)',
    group: 'function'
  },
  mode_switch: { label: '心房頻拍でのモードスイッチ', group: 'function' },
  chronotropic_incompetence: { label: '変時性不全', group: 'function' },
  fusion: { label: 'フュージョン', group: 'function' },
  upper_rate_behavior: {
    label: '上限レートの動作(ペースメーカー Wenckebach)',
    group: 'function'
  },
  av_search: { label: 'AV 延長サーチの動作', group: 'function' },
  atrial_priority: {
    label: 'AAI⇄DDD 切り替え型の心室ペーシング抑制(MVP など)の動作',
    group: 'function'
  },
  af_tracking: { label: 'モードスイッチ OFF での心房細動の追従', group: 'function' },
  rnrvas: { label: 'RNRVAS(反復性非リエントリー性室房同期)', group: 'function' },
  safety_pacing: {
    label: '心室期外収縮によるセーフティペーシング(正常の動作)',
    group: 'function'
  },
  tarp_2to1: {
    label: 'TARP による 2:1 ブロック(上限レートの手前で 2:1 になる)',
    group: 'function'
  },
  flutter_lock_in: {
    label: '心房粗動の 2:1 lock-in(F 波が 1 つおきにブランキングに入り、モードスイッチが働かない)',
    group: 'function'
  }
} as const satisfies Record<string, { label: MessageKey; group: PacemakerCategory }>

export type PhenomenonId = keyof typeof PHENOMENA

export const ACTIONS = {
  keep_settings: '機器は正しく動いている。設定は変えず経過を見る',
  brief_threshold_test:
    '機器は正しく動いている。補充調律が遅い・無いので、閾値テストは捕捉が切れたらすぐ止める',
  report_progression: '設定は変えず、伝導障害が進んだので医師へ報告する',
  program_ddd: '医師へ報告し、指示で DDD に変える',
  raise_output: '医師の指示で直ちに出力(電圧・パルス幅)を上げ、報告する',
  reposition_lead: '胸部 X 線とリードの再留置の検討のため、医師へ報告する',
  replace_lead: '急いで医師へ報告し、リードの交換を検討する(それまで医師の指示で出力を上げる)',
  replace_generator: '本体(電池)の交換を、医師と早めに予定する',
  raise_sensitivity: '医師の指示で感度を上げ(数値を下げ)、波高の低下を医師へ報告する',
  lower_sensitivity: '医師の指示で心室の感度を鈍くする(数値を上げる)か、心室の不応期を延ばす',
  extend_pvab: '医師の指示で心室の後の心房ブランキング(PVAB)を延ばす',
  lower_a_output: '医師の指示で心房の出力(パルス幅)を下げる',
  extend_pvarp: '医師の指示でマグネットを当てて止め、PVARP を延ばす',
  extend_av_delay: '捕捉不全ではない。医師と AV ディレイの延長を検討する',
  lower_rate: '医師の指示で下限レートを下げて自己の調律を出し、二腔への変更も検討する',
  rate_response_on: '医師の指示でレート応答を入れる',
  mode_switch_on: '医師の指示でオートモードスイッチを入れる(または DDI に変える)',
  pvc_response_on: '医師の指示で PVC 応答(PVC の後だけ PVARP を延ばす)を入れる',
  program_ddi: '医師へ報告し、医師の指示で DDI に変える',
  shorten_av_delay: '医師の指示で下限レートを下げるか、心房の刺激の後の AV ディレイを短くする',
  treat_cause:
    '機器は正しく動いている。心拍数が半分になったことを医師へ急いで報告し、出血など原因の治療を急いでもらう'
} as const satisfies Record<string, MessageKey>

export type ActionId = keyof typeof ACTIONS

export interface QuickAnswer {
  phenomenon: PhenomenonId
  action: ActionId
}

/** 症例ごとの正解(現象・対処) */
export const QUICK_ANSWERS: Readonly<Record<string, QuickAnswer>> = {
  'pm-001': { phenomenon: 'complete_av_block', action: 'brief_threshold_test' },
  'pm-002': { phenomenon: 'sick_sinus', action: 'keep_settings' },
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
  'pm-021': { phenomenon: 'fusion', action: 'extend_av_delay' },
  'pm-022': { phenomenon: 'upper_rate_behavior', action: 'keep_settings' },
  'pm-023': { phenomenon: 'threshold_rise', action: 'raise_output' },
  'pm-024': { phenomenon: 'av_search', action: 'keep_settings' },
  'pm-025': { phenomenon: 'atrial_priority', action: 'keep_settings' },
  'pm-026': { phenomenon: 'aai_av_block', action: 'program_ddd' },
  'pm-027': { phenomenon: 'mobitz2', action: 'report_progression' },
  'pm-028': { phenomenon: 'af_tracking', action: 'mode_switch_on' },
  'pm-029': { phenomenon: 'crosstalk', action: 'lower_a_output' },
  'pm-030': { phenomenon: 'rnrvas', action: 'shorten_av_delay' },
  'pm-031': { phenomenon: 'v_undersensing', action: 'raise_sensitivity' },
  'pm-032': { phenomenon: 'pmt', action: 'pvc_response_on' },
  'pm-033': { phenomenon: 'safety_pacing', action: 'keep_settings' },
  'pm-034': { phenomenon: 'tarp_2to1', action: 'treat_cause' },
  'pm-035': { phenomenon: 'flutter_lock_in', action: 'program_ddi' },
  'pm-036': { phenomenon: 'threshold_rise', action: 'raise_output' },
  'pm-037': { phenomenon: 'pmt', action: 'program_ddi' }
}

export interface NotWrong {
  phenomena?: readonly PhenomenonId[]
  actions?: readonly ActionId[]
}

/**
 * 症例で実際に起きている(または同じく正しい)ので、不正解として出さない現象・対処。
 * 2026-12-17 医学的レビュー → オーナー決定(症例ごとに除外の一覧を持つ)。
 * もとの調律(完全房室ブロック・洞の徐脈 60 /分未満など)や、同じく妥当な対処を入れる
 */
export const NOT_WRONG: Readonly<Record<string, NotWrong>> = {
  'pm-001': { actions: ['keep_settings'] },
  'pm-002': {
    phenomena: ['sinus_arrest', 'chronotropic_incompetence'],
    actions: ['brief_threshold_test']
  },
  'pm-003': { actions: ['keep_settings'] },
  'pm-004': { actions: ['brief_threshold_test'] },
  // 2:1 はもとが Mobitz II(コアの av_block: mobitz2)
  'pm-005': { phenomena: ['mobitz2'] },
  'pm-007': { phenomena: ['sick_sinus'], actions: ['brief_threshold_test'] },
  // 小さな位置ずれは X 線で確かめる(解説)。もとは完全房室ブロック
  'pm-008': { phenomena: ['dislodgement', 'complete_av_block'], actions: ['reposition_lead'] },
  // 位置ずれ・断線・絶縁不良でも閾値は上がり、交換・再留置までは出力を上げてしのぐ
  'pm-009': { phenomena: ['threshold_rise', 'sick_sinus'], actions: ['raise_output'] },
  'pm-010': { phenomena: ['threshold_rise', 'complete_av_block'], actions: ['raise_output'] },
  'pm-011': { phenomena: ['threshold_rise', 'complete_av_block'], actions: ['raise_output'] },
  'pm-014': { phenomena: ['complete_av_block'] },
  'pm-015': { phenomena: ['complete_av_block'] },
  // PVC の後に PVARP を延ばす機能も解説の対処
  'pm-016': { phenomena: ['sick_sinus'], actions: ['pvc_response_on'] },
  'pm-017': { phenomena: ['complete_av_block'] },
  // 下限レートを下げるのは shorten_av_delay の文言にもある
  'pm-018': { actions: ['shorten_av_delay'] },
  'pm-019': { phenomena: ['complete_av_block'], actions: ['brief_threshold_test'] },
  'pm-020': { phenomena: ['sick_sinus'] },
  'pm-021': { phenomena: ['sick_sinus'] },
  'pm-022': { phenomena: ['complete_av_block'], actions: ['brief_threshold_test'] },
  'pm-023': { phenomena: ['complete_av_block'] },
  'pm-024': { phenomena: ['sick_sinus'] },
  // もとの調律は Wenckebach(5:4)で、AAI+ の区間ではそのまま見える
  'pm-025': { phenomena: ['wenckebach', 'aai_av_block'] },
  'pm-026': { phenomena: ['wenckebach', 'sick_sinus'] },
  // 解説の対処は「オートモードスイッチを入れるか、DDI に変える」
  'pm-028': { phenomena: ['complete_av_block'], actions: ['program_ddi'] },
  // 心室の感度を鈍くしてもクロストークは止まる(答えは心房の出力)
  // セーフティペーシングも起きている(AP から 110 ms で心室を刺激)
  'pm-029': {
    phenomena: ['complete_av_block', 'sick_sinus', 'safety_pacing'],
    actions: ['lower_sensitivity']
  },
  // もとは洞徐脈(約 50 /分)。下限レートを下げるのも答え(解説)
  'pm-030': { phenomena: ['sick_sinus'], actions: ['lower_rate'] },
  // PVARP を延ばしても防げる(ただし 120 /分を超えると 2:1。解説)。もとは洞調律(約 57 /分)
  'pm-032': { phenomena: ['sick_sinus'], actions: ['extend_pvarp'] },
  // 洞徐脈(約 45 /分)。刺激は PVC の QRS に重なる(偽フュージョン)
  'pm-033': { phenomena: ['sick_sinus', 'fusion'] },
  // もとは完全房室ブロック
  'pm-034': { phenomena: ['complete_av_block'] },
  // もとは完全房室ブロック。オートモードスイッチの対処にも DDI がある
  // もとは完全房室ブロック。オートモードスイッチの対処にも DDI がある。
  // 数える心房の間隔(480 ms)は上限レートの間隔(500 ms)より短く、上限レートの動作も混ざる
  'pm-035': {
    phenomena: ['complete_av_block', 'upper_rate_behavior'],
    actions: ['mode_switch_on']
  },
  // R 波も下がっていて、感度を上げるのも解説の対処。もとは完全房室ブロック
  'pm-036': {
    phenomena: ['complete_av_block', 'v_undersensing'],
    actions: ['raise_sensitivity']
  },
  // オートモードスイッチの対処にも DDI がある。もとは洞調律(約 55 /分)
  'pm-037': { phenomena: ['sick_sinus'], actions: ['mode_switch_on'] }
}

/** まぎらわしい現象の組み(不正解はまずここから取る) */
export const SIMILAR_PHENOMENA: readonly (readonly PhenomenonId[])[] = [
  ['complete_av_block', 'av_block_2to1', 'wenckebach', 'mobitz2', 'aai_av_block'],
  ['sick_sinus', 'sinus_arrest', 'chronotropic_incompetence', 'slow_af'],
  ['threshold_rise', 'dislodgement', 'lead_fracture', 'insulation_failure', 'battery_eri'],
  ['a_undersensing', 'v_undersensing', 't_wave_oversensing', 'far_field_oversensing'],
  ['t_wave_oversensing', 'far_field_oversensing', 'crosstalk'],
  ['pmt', 'upper_rate_behavior', 'mode_switch', 'af_tracking'],
  ['fusion', 'threshold_rise', 'v_undersensing'],
  ['av_search', 'atrial_priority', 'wenckebach', 'mobitz2', 'fusion'],
  ['pacemaker_syndrome', 'pmt', 'complete_av_block'],
  ['far_field_oversensing', 'mode_switch', 'af_tracking'],
  ['rnrvas', 'pmt', 'pacemaker_syndrome', 'crosstalk'],
  ['safety_pacing', 'crosstalk', 'fusion', 'v_undersensing'],
  ['tarp_2to1', 'upper_rate_behavior', 'av_block_2to1', 'mode_switch'],
  ['flutter_lock_in', 'mode_switch', 'af_tracking', 'far_field_oversensing', 'upper_rate_behavior']
]

/** まぎらわしい対処の組み */
export const SIMILAR_ACTIONS: readonly (readonly ActionId[])[] = [
  ['raise_output', 'reposition_lead', 'replace_lead', 'replace_generator'],
  ['raise_sensitivity', 'lower_sensitivity', 'extend_pvab', 'lower_a_output'],
  ['extend_pvarp', 'mode_switch_on', 'rate_response_on', 'lower_rate', 'keep_settings'],
  ['extend_av_delay', 'keep_settings', 'raise_output', 'lower_rate'],
  ['keep_settings', 'brief_threshold_test', 'report_progression', 'program_ddd'],
  ['pvc_response_on', 'extend_pvarp', 'program_ddi', 'mode_switch_on', 'lower_rate'],
  ['shorten_av_delay', 'lower_rate', 'extend_pvarp', 'extend_av_delay', 'pvc_response_on'],
  ['treat_cause', 'keep_settings', 'report_progression', 'program_ddi']
]

/** 難易度ごとの選択肢の数(初級 3・中級 4・上級 5) */
export const CHOICE_COUNT: Record<Difficulty, number> = { 1: 3, 2: 4, 3: 5 }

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
 * 不正解は 1) 正解と同じ組み 2) 同じまとまり 3) 残り全部 の順に、それぞれの中は乱数で選ぶ。
 * notWrong(症例で同じく正しいもの)は出さない
 */
function _pick<T extends string>(
  correct: T,
  all: readonly T[],
  similar: readonly (readonly T[])[],
  sameGroup: (id: T) => boolean,
  notWrong: readonly T[],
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
      if (!notWrong.includes(id)) chosen.add(id)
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
  const notWrong = NOT_WRONG[caseId] ?? {}
  const phenomena = _pick(
    answer.phenomenon,
    phenomenonIds,
    SIMILAR_PHENOMENA,
    id => PHENOMENA[id].group === group,
    notWrong.phenomena ?? [],
    count,
    random
  )
  const actions = _pick(
    answer.action,
    Object.keys(ACTIONS) as ActionId[],
    SIMILAR_ACTIONS,
    () => false,
    notWrong.actions ?? [],
    count,
    random
  )
  return { answer, phenomena, actions }
}

export const phenomenonLabel = (id: PhenomenonId): MessageKey => PHENOMENA[id].label
export const actionLabel = (id: ActionId): MessageKey => ACTIONS[id]
