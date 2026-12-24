/**
 * スマホでは、下へスクロールしたらサイトのヘッダー([data-site-header])を隠し、上へスクロールしたら出す。
 * ヘッダーの下に貼り付く段は、CSS 変数 --header-offset(出ていれば 3.5rem、隠れていれば 0px)を top に使う
 */

/** ヘッダーの高さ(px)。これより上にいるときは隠さない */
const _HEADER_PX = 56
/** これより小さい動きでは切り替えない(指のぶれ・慣性の終わり) */
const _THRESHOLD_PX = 8
/** スマホの縦と、スマホの横(高さが低い) */
const _PHONE = '(max-width: 639px), (pointer: coarse) and (max-height: 500px)'

/** 次に隠すか。changed が false なら、動きが小さくて基準の位置を変えない */
export function nextHeaderState(
  hidden: boolean,
  y: number,
  baseY: number
): { hidden: boolean; changed: boolean } {
  if (y <= _HEADER_PX) return { hidden: false, changed: true }
  const delta = y - baseY
  if (Math.abs(delta) < _THRESHOLD_PX) return { hidden, changed: false }
  return { hidden: delta > 0, changed: true }
}

/** いまヘッダーが覆っている高さ(px)。隠れていれば 0 */
export function headerOffsetPx(): number {
  const header = document.querySelector<HTMLElement>('[data-site-header]')
  if (!header) return 0
  return header.dataset.hidden === 'true' ? 0 : header.offsetHeight
}

export function startHeaderAutoHide(): void {
  const header = document.querySelector<HTMLElement>('[data-site-header]')
  if (!header) return
  const phone = window.matchMedia(_PHONE)
  let hidden = false
  let baseY = window.scrollY
  let frame = 0

  const apply = (next: boolean) => {
    if (next === hidden) return
    hidden = next
    header.dataset.hidden = String(next)
    document.documentElement.style.setProperty('--header-offset', next ? '0px' : '3.5rem')
  }
  /** メニューを開いている間・ヘッダーの中にフォーカスがある間は出したまま */
  const pinned = () =>
    !phone.matches ||
    !!header.querySelector('details[open]') ||
    header.contains(document.activeElement)

  const update = () => {
    frame = 0
    const y = window.scrollY
    if (pinned()) {
      apply(false)
      baseY = y
      return
    }
    const state = nextHeaderState(hidden, y, baseY)
    if (!state.changed) return
    baseY = y
    apply(state.hidden)
  }
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(update)
  }

  window.addEventListener('scroll', schedule, { passive: true })
  phone.addEventListener('change', schedule)
  header.addEventListener('focusin', () => apply(false))
  header.addEventListener('toggle', schedule, true)
}
