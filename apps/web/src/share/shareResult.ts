/**
 * プレイの結果を共有する文とリンク(シミュレータに依らない。2026-12-11 オーナー決定)。
 * 病名・症例の中身は出さず、点・星・症例の番号だけ(ランダムの出題のネタばれを防ぐ)。リンクは同じ症例を遊ぶページ
 */
import type { Stars } from '@/gamification/types'
import { t } from '@/i18n'

export interface ShareContent {
  /** シミュレータの名前(訳した文) */
  simLabel: string
  hashtag: string
  caseId: string
  /** 同じ症例を遊ぶページの URL(絶対) */
  url: string
  points: number
  stars: Stars
  /** 症例の難易度の名前(訳した文。初級・中級・上級) */
  level: string
}

export const starText = (stars: Stars) => '★'.repeat(stars) + '☆'.repeat(3 - stars)

/** 共有の文(URL は入れない。共有の先が別に付ける) */
export function shareText(content: ShareContent): string {
  const text = t('{sim}の症例 {caseId}({level})で {stars} {points} pt。同じ症例に挑戦してみて', {
    sim: content.simLabel,
    caseId: content.caseId,
    level: content.level,
    stars: starText(content.stars),
    points: content.points
  })
  return `${text} #${content.hashtag}`
}

/** X の投稿の画面 */
export function xShareUrl(content: ShareContent): string {
  const params = new URLSearchParams({ text: shareText(content), url: content.url })
  return `https://x.com/intent/post?${params}`
}

/** LINE で送る画面(文と URL を 1 つの文で渡す) */
export function lineShareUrl(content: ShareContent): string {
  return `https://line.me/R/share?text=${encodeURIComponent(`${shareText(content)}\n${content.url}`)}`
}

/** 共有の画像のファイル名 */
export const shareFileName = (content: ShareContent) => `result-${content.caseId}.png`
