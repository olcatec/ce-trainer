/**
 * 所見の答え合わせと、答えに応じたコメント(決まった規則。症例ごとの解説は debrief)
 */
import type { MessageKey, Params } from '@/i18n'
import type { CathCaseDoc, Severity } from './caseDoc'
import { responsibleLesion, SEVERITIES } from './caseDoc'
import {
  coronaryLabel,
  coronaryOf,
  FINDING_HINTS,
  FINDING_KEYS,
  FINDING_LABELS,
  injectedSide,
  lesionFindings,
  type FindingKey
} from './findings'
import type { ViewSummary } from './viewLog'

/** 利用者の答え(記録しなければ null) */
export interface CathAnswer {
  segment: string
  severity: Severity
  findings: FindingKey[]
}

export interface Comment {
  key: MessageKey
  params?: Params
}

export interface CathJudgment {
  answered: boolean
  segment: { ok: boolean; yours: string | null; truth: string; comments: Comment[] }
  severity: { ok: boolean; yours: Severity | null; truth: Severity; comments: Comment[] }
  findings: {
    ok: boolean
    yours: FindingKey[] | null
    truth: FindingKey[]
    missed: FindingKey[]
    extra: FindingKey[]
    comments: Comment[]
  }
  /** 左右の冠動脈を両方造影したか */
  bothSides: boolean
  /** 責任病変のある冠動脈を見た方向の数 */
  views: number
  viewingComments: Comment[]
}

/** 区域の境目(よく間違える所)の目安 */
const _BOUNDARY: Record<ReturnType<typeof coronaryOf>, MessageKey> = {
  rca: '右冠動脈は、右室枝まで #1・鋭縁枝まで #2・後下行枝の分かれ目まで #3 です。',
  lmt: '左主幹部(#5)は、前下行枝と回旋枝に分かれる所までです。',
  lad: '前下行枝は、第 1 中隔枝まで #6・第 2 対角枝まで #7・その先が #8 です。',
  lcx: '回旋枝は、鈍縁枝まで #11・鈍縁枝が #12・その先が #13 です。'
}

function _segment(doc: CathCaseDoc, answer: CathAnswer | null, summary: ViewSummary) {
  const truth = doc.quiz.segment
  const yours = answer?.segment ?? null
  const ok = yours !== null && doc.quiz.accept.includes(yours)
  const comments: Comment[] = []
  if (yours === null) comments.push({ key: '区域を選んでいません。' })
  else if (!ok && coronaryOf(yours) === coronaryOf(truth)) {
    comments.push({ key: '同じ冠動脈の、別の区域です。' }, { key: _BOUNDARY[coronaryOf(truth)] })
  } else if (!ok) {
    const vessel = coronaryLabel(coronaryOf(truth))
    comments.push({ key: '責任病変は{vessel}にあります。', params: { vessel: vessel } })
    if (!summary.vessels.includes(injectedSide(truth))) {
      comments.push({ key: 'その冠動脈を造影していません。' })
    }
  }
  return { ok, yours, truth, comments }
}

function _severity(doc: CathCaseDoc, answer: CathAnswer | null) {
  const truth = doc.quiz.severity
  const yours = answer?.severity ?? null
  const ok = yours !== null && doc.quiz.severity_accept.includes(yours)
  const comments: Comment[] = []
  if (yours === null) comments.push({ key: '狭窄度を選んでいません。' })
  else if (ok && yours !== truth) comments.push({ key: '目測で分けにくい差なので、正解にします。' })
  else if (!ok && truth === 100 && yours === 99) {
    comments.push({ key: '先が順行性に染まらないので、閉塞(100 %)です。' })
  } else if (!ok && truth === 99 && yours === 100) {
    comments.push({ key: '先が遅れて薄く染まるので、閉塞ではなく 99 % です。' })
  } else if (!ok) {
    const lower = SEVERITIES.indexOf(yours) < SEVERITIES.indexOf(truth)
    comments.push({
      key: lower
        ? '実際はもっと強い狭窄です。いちばん細く見える角度で、前後の正常な所と比べましょう。'
        : '実際はもっと軽い狭窄です。短縮や枝の重なりで細く見えていないか、別の角度でも確かめましょう。'
    })
  }
  return { ok, yours, truth, comments }
}

function _findings(doc: CathCaseDoc, answer: CathAnswer | null) {
  const truth = lesionFindings(responsibleLesion(doc)!)
  const yours = answer?.findings ?? null
  const chosen = new Set(yours ?? [])
  const missed = truth.filter(key => !chosen.has(key))
  const extra = FINDING_KEYS.filter(key => chosen.has(key) && !truth.includes(key))
  const comments: Comment[] = [
    ...missed.map((key): Comment => ({
      key: '{name}を見落としています。{hint}',
      params: { name: FINDING_LABELS[key], hint: FINDING_HINTS[key] }
    })),
    ...extra.map((key): Comment => ({
      key: '{name}は、この病変にはありません。',
      params: { name: FINDING_LABELS[key] }
    }))
  ]
  if (yours === null) comments.unshift({ key: '病変の所見を記録していません。' })
  return {
    ok: yours !== null && missed.length === 0 && extra.length === 0,
    yours,
    truth,
    missed,
    extra,
    comments
  }
}

export function judgeCath(
  doc: CathCaseDoc,
  answer: CathAnswer | null,
  summary: ViewSummary
): CathJudgment {
  const side = injectedSide(doc.quiz.segment)
  const bothSides = summary.vessels.includes('lca') && summary.vessels.includes('rca')
  const views = summary.views[side].length
  const viewingComments: Comment[] = []
  if (!bothSides) {
    viewingComments.push({
      key: '反対側の冠動脈も造影しましょう(別の病変・側副血行路を見落とさないため)。'
    })
  }
  if (views < 2) {
    viewingComments.push({
      key: '病変のある冠動脈は、2 方向以上で見ましょう(1 方向では短縮と重なりで見落とします)。'
    })
  }
  return {
    answered: answer !== null,
    segment: _segment(doc, answer, summary),
    severity: _severity(doc, answer),
    findings: _findings(doc, answer),
    bothSides,
    views,
    viewingComments
  }
}
