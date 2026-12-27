/**
 * ホームのアプリの一覧を分野のタグで絞り込む(2026-12-23 オーナー決定)。
 * 一覧の上のタグのボタンか、カードのタグを押すと、その場で絞り込み、URL の ?tag= にも残す(共有できる)。
 * JavaScript が無いときは、絞り込みのボタンを出さず、全部のアプリを見せる(静的な HTML のまま)
 */

/** URL の ?tag= を読む。知らないタグは無視して「すべて」にする */
export function readTag(search: string, known: readonly string[]): string | null {
  const tag = new URLSearchParams(search).get('tag')
  return tag && known.includes(tag) ? tag : null
}

/** タグを ?tag= に書いた URL(ほかのクエリと # は残す。null なら ?tag= を消す) */
export function withTag(href: string, tag: string | null): string {
  const url = new URL(href)
  if (tag) url.searchParams.set('tag', tag)
  else url.searchParams.delete('tag')
  return url.pathname + url.search + url.hash
}

/** カードを出すか(data-tags は空白区切りのタグ) */
export function cardShown(cardTags: string, tag: string | null): boolean {
  return tag === null || cardTags.split(/\s+/).includes(tag)
}

/** 絞り込みを結ぶ。root は [data-app-filter] の要素 */
export function bindAppTagFilter(root: HTMLElement): void {
  const bar = root.querySelector<HTMLElement>('[data-app-filter-bar]')
  const status = root.querySelector<HTMLElement>('[data-app-filter-status]')
  if (!bar) return
  const cards = [...root.querySelectorAll<HTMLElement>('[data-tags]')]
  const known = [...bar.querySelectorAll<HTMLElement>('[data-filter-tag]')]
    .map(button => button.dataset.filterTag ?? '')
    .filter(Boolean)

  const apply = (tag: string | null, announce: boolean): void => {
    let shown = 0
    for (const card of cards) {
      card.hidden = !cardShown(card.dataset.tags ?? '', tag)
      if (!card.hidden) shown++
    }
    for (const button of bar.querySelectorAll<HTMLElement>('[data-filter-tag]'))
      button.setAttribute('aria-pressed', String((button.dataset.filterTag || null) === tag))
    if (announce && status)
      status.textContent = (status.dataset.template ?? '').replace('{n}', String(shown))
  }

  root.addEventListener('click', event => {
    if (!(event.target instanceof Element)) return
    const button = event.target.closest<HTMLElement>('[data-filter-tag]')
    if (!button || !root.contains(button)) return
    const tag = button.dataset.filterTag || null
    if (tag !== null && !known.includes(tag)) return
    apply(tag, true)
    history.replaceState(history.state, '', withTag(location.href, tag))
    // カードのタグから絞ったときは、絞り込みのボタンが見える所へ戻し、押された側のボタンへフォーカスを移す
    // (押したカードが隠れてフォーカスが行き場を失わないように)
    if (!bar.contains(button)) {
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
      bar.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' })
      bar
        .querySelector<HTMLElement>(`[data-filter-tag="${tag ?? ''}"]`)
        ?.focus({ preventScroll: true })
    }
  })

  bar.hidden = false
  // カードのタグは JavaScript が無いと何もしないので、ここで押せるようにする
  for (const chip of root.querySelectorAll<HTMLButtonElement>('button[data-filter-tag][disabled]'))
    chip.disabled = false
  apply(readTag(location.search, known), false)
}
