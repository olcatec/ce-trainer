/**
 * 共有の画像(1200×630。SNS のカードと同じ比)をブラウザの canvas で描く。サーバーは使わない。
 * 左に名前・症例の番号・星・点、右に機器の画面の絵。病名・症例の中身は描かない
 */
import { t } from '@/i18n'
import type { ShareContent } from './shareResult'

export const IMAGE_WIDTH = 1200
export const IMAGE_HEIGHT = 630

const FONT = "system-ui, -apple-system, 'Hiragino Sans', 'Yu Gothic UI', 'Meiryo', sans-serif"
const COLOR = {
  ground: '#0b1220',
  text: '#ffffff',
  muted: '#94a3b8',
  accent: '#5eead4',
  star: '#fbbf24',
  starOff: '#334155'
}

export interface ImageExtras {
  /** サイトの名前(左上) */
  siteName: string
  /** 星ごとの意味と、満たしたか */
  stars: { label: string; met: boolean }[]
  /** 右に置く絵のパス */
  picture?: string
  /** 右下に置くロゴ(白。臨床工学技士.com。2026-12-11 オーナー依頼) */
  logo?: string
  /** 右下に出すホスト名 */
  host: string
}

function _loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => resolve(null)
    image.src = src
  })
}

function _star(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, fill: string) {
  ctx.beginPath()
  for (let i = 0; i < 10; i++) {
    const radius = i % 2 === 0 ? r : r * 0.45
    const angle = -Math.PI / 2 + (i * Math.PI) / 5
    ctx.lineTo(cx + radius * Math.cos(angle), cy + radius * Math.sin(angle))
  }
  ctx.closePath()
  ctx.fillStyle = fill
  ctx.fill()
}

function _picture(ctx: CanvasRenderingContext2D, image: HTMLImageElement) {
  const x = 560
  const width = IMAGE_WIDTH - x + 40
  const height = (image.height / image.width) * width
  const y = (IMAGE_HEIGHT - height) / 2 - 20
  ctx.globalAlpha = 0.9
  ctx.drawImage(image, x, y, width, height)
  ctx.globalAlpha = 1
  // 左の文字の側へ、地の色にぼかす
  const fade = ctx.createLinearGradient(x, 0, x + 260, 0)
  fade.addColorStop(0, COLOR.ground)
  fade.addColorStop(1, 'rgba(11, 18, 32, 0)')
  ctx.fillStyle = fade
  ctx.fillRect(x, 0, 260, IMAGE_HEIGHT)
  const bottom = ctx.createLinearGradient(0, IMAGE_HEIGHT - 200, 0, IMAGE_HEIGHT)
  bottom.addColorStop(0, 'rgba(11, 18, 32, 0)')
  bottom.addColorStop(1, COLOR.ground)
  ctx.fillStyle = bottom
  ctx.fillRect(x, IMAGE_HEIGHT - 200, width, 200)
}

/** 画像を描いて PNG で返す */
export async function renderResultImage(content: ShareContent, extras: ImageExtras): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = IMAGE_WIDTH
  canvas.height = IMAGE_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas を使えません')
  ctx.fillStyle = COLOR.ground
  ctx.fillRect(0, 0, IMAGE_WIDTH, IMAGE_HEIGHT)
  const [picture, logo] = await Promise.all([
    extras.picture ? _loadImage(extras.picture) : null,
    extras.logo ? _loadImage(extras.logo) : null
  ])
  if (picture) _picture(ctx, picture)

  const left = 64
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = COLOR.muted
  ctx.font = `500 26px ${FONT}`
  ctx.fillText(extras.siteName, left, 84)
  ctx.fillStyle = COLOR.text
  ctx.font = `700 58px ${FONT}`
  ctx.fillText(content.simLabel, left, 160)
  ctx.fillStyle = COLOR.accent
  ctx.font = `600 30px ${FONT}`
  ctx.fillText(
    t('症例 {caseId}・{level}', { caseId: content.caseId, level: content.level }),
    left,
    212
  )

  extras.stars.forEach((star, index) => {
    _star(ctx, left + 34 + index * 82, 290, 34, star.met ? COLOR.star : COLOR.starOff)
  })
  ctx.fillStyle = COLOR.text
  ctx.font = `700 120px ${FONT}`
  const points = String(content.points)
  ctx.fillText(points, left, 440)
  const pointsWidth = ctx.measureText(points).width
  ctx.font = `700 44px ${FONT}`
  ctx.fillText('pt', left + pointsWidth + 14, 440)

  ctx.font = `500 24px ${FONT}`
  extras.stars.forEach((star, index) => {
    ctx.fillStyle = star.met ? COLOR.star : COLOR.muted
    ctx.fillText(`${star.met ? '★' : '☆'} ${star.label}`, left, 496 + index * 38)
  })

  ctx.fillStyle = COLOR.muted
  ctx.font = `500 24px ${FONT}`
  ctx.textAlign = 'right'
  ctx.fillText(extras.host, IMAGE_WIDTH - 48, IMAGE_HEIGHT - 36)
  if (logo) {
    const height = 36
    const width = (logo.width / logo.height) * height
    ctx.drawImage(logo, IMAGE_WIDTH - 48 - width, IMAGE_HEIGHT - 108, width, height)
  }
  ctx.textAlign = 'left'

  return new Promise((resolve, reject) =>
    canvas.toBlob(
      blob => (blob ? resolve(blob) : reject(new Error('画像を作れません'))),
      'image/png'
    )
  )
}
