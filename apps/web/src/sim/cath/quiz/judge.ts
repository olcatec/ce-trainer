/** 所見を区域ごとに照合する。空の配列は「対象病変なし」、null は未回答。 */
import type { CathCaseDoc } from '@/sim/cath/quiz/caseDoc'
import { injectedSide } from '@/sim/cath/quiz/findings'
import { judgeLesion, targetOf, type CathAnswer, type Comment } from '@/sim/cath/quiz/judgeLesion'
import type { ViewSummary } from '@/sim/cath/quiz/viewLog'

export type { CathAnswer, Comment }
export type CathSubmission = CathAnswer | CathAnswer[]
export type LesionJudgment = ReturnType<typeof judgeLesion>
export interface CathJudgment {
  answered: boolean
  answeredNone: boolean
  lesions: LesionJudgment[]
  extra: CathAnswer[]
  bothSides: boolean
  /** 複数の造影側が対象なら、少ない側の方向数 */
  views: number
  requireBothViews: boolean
  viewingComments: Comment[]
}

export function judgeCath(
  doc: CathCaseDoc,
  answer: CathSubmission | null,
  summary: ViewSummary
): CathJudgment {
  const remaining = answer === null ? [] : Array.isArray(answer) ? [...answer] : [answer]
  const answeredNone = answer !== null && remaining.length === 0
  // 順不同。正しい区域を先に確保してから、誤答を残りの区域と比較する。
  const matches = doc.lesions.map(lesion => {
    const target = targetOf(doc, lesion)
    const index = remaining.findIndex(row => target.accept.includes(row.segment))
    return index < 0 ? null : remaining.splice(index, 1)[0]
  })
  const lesions = doc.lesions.map((lesion, i) =>
    judgeLesion(doc, lesion, matches[i] ?? remaining.shift() ?? null, summary)
  )
  const sides = new Set(doc.lesions.map(lesion => injectedSide(lesion.segment)))
  const requireBothViews = sides.size !== 1
  const views = requireBothViews
    ? Math.min(summary.views.lca.length, summary.views.rca.length)
    : summary.views[sides.has('rca') ? 'rca' : 'lca'].length
  const bothSides = summary.vessels.includes('lca') && summary.vessels.includes('rca')
  const viewingComments: Comment[] = []
  if (!bothSides) {
    viewingComments.push({
      key: '反対側の冠動脈も造影しましょう(別の病変・側副血行路を見落とさないため)。'
    })
  }
  if (views < 2) {
    viewingComments.push({
      key: requireBothViews
        ? '左右をそれぞれ 2 方向以上で確認しましょう。'
        : '病変のある冠動脈は、2 方向以上で見ましょう(1 方向では短縮と重なりで見落とします)。'
    })
  }
  return {
    answered: answer !== null,
    answeredNone,
    lesions,
    extra: remaining,
    bothSides,
    views,
    requireBothViews,
    viewingComments
  }
}
