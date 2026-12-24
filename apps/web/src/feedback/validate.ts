/**
 * お問い合わせ・アンケートの形と、送る前の検査(Firebase を読まない。フォームが最初から使う)。
 * 送るのは inquiry.ts・survey.ts(送るときに初めて Firebase を読む)
 */
import {
  EMAIL_PATTERN,
  INQUIRY_CATEGORIES,
  INQUIRY_LIMITS,
  SURVEY_LIMITS,
  SURVEY_ROLES,
  type InquiryCategory,
  type Scale,
  type SurveyRole
} from './limits'
import type { PlayMode } from '@/records/attempts'
import type { SimulatorId } from '@/simulators'

export interface InquiryInput {
  category: InquiryCategory
  name: string
  email: string
  message: string
  /** どのページから送ったか(パスだけ) */
  page: string
}

export type InquiryError = 'category' | 'email' | 'message' | 'name' | 'page'

/** 送る前の検査。問題のある項目を返す(無ければ空) */
export function validateInquiry(input: InquiryInput): InquiryError[] {
  const errors: InquiryError[] = []
  if (!INQUIRY_CATEGORIES.includes(input.category)) errors.push('category')
  if (input.name.trim().length > INQUIRY_LIMITS.name) errors.push('name')
  const email = input.email.trim()
  if (email.length > INQUIRY_LIMITS.email || !EMAIL_PATTERN.test(email)) errors.push('email')
  const message = input.message.trim()
  if (message.length === 0 || message.length > INQUIRY_LIMITS.message) errors.push('message')
  if (input.page.length > INQUIRY_LIMITS.page) errors.push('page')
  return errors
}

export interface SurveyAnswers {
  /** 役に立ったか(5 = とても) */
  usefulness: Scale | null
  /** 難しさ(1 = とても易しい・5 = とても難しい) */
  difficulty: Scale | null
  /** 実機らしさ(5 = とても) */
  realism: Scale | null
  role: SurveyRole | null
  comment: string
}

/** 答えと一緒に残す、練習の概要(診断は入れない。症例は番号だけ) */
export interface SurveyContext {
  sim: SimulatorId
  scenarioId: string
  mode: PlayMode
  /** 所見の正解の数と問いの数 */
  rhythmCorrect?: number
  rhythmTotal?: number
  /** 閾値の判定(心房は無ければ null) */
  thresholdA?: string | null
  thresholdV?: string
}

export function hasAnswer(answers: SurveyAnswers): boolean {
  return (
    answers.usefulness !== null ||
    answers.difficulty !== null ||
    answers.realism !== null ||
    answers.role !== null ||
    answers.comment.trim() !== ''
  )
}

export function validateSurvey(answers: SurveyAnswers, context: SurveyContext): boolean {
  const scaleOk = (value: Scale | null) => value === null || (value >= 1 && value <= 5)
  return (
    hasAnswer(answers) &&
    scaleOk(answers.usefulness) &&
    scaleOk(answers.difficulty) &&
    scaleOk(answers.realism) &&
    (answers.role === null || SURVEY_ROLES.includes(answers.role)) &&
    answers.comment.trim().length <= SURVEY_LIMITS.comment &&
    context.scenarioId.length <= SURVEY_LIMITS.scenarioId
  )
}
