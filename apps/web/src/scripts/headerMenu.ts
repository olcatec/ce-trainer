/**
 * ヘッダーのメニュー(<details data-header-menu>)を閉じる: 外を押したとき・Esc・別のメニューを開いたとき・メニューの中のリンクを押したとき。
 * 開くこと自体は <details> がする(JavaScript が無くても開ける)
 */
export function startHeaderMenu(): void {
  const menus = [...document.querySelectorAll<HTMLDetailsElement>('details[data-header-menu]')]
  if (!menus.length) return
  const closeAll = (except?: HTMLDetailsElement) => {
    for (const menu of menus) if (menu !== except) menu.open = false
  }
  for (const menu of menus) {
    menu.addEventListener('toggle', () => {
      if (menu.open) closeAll(menu)
    })
    menu.addEventListener('click', event => {
      if ((event.target as HTMLElement).closest('a')) menu.open = false
    })
  }
  document.addEventListener('click', event => {
    const inside = menus.some(menu => menu.contains(event.target as Node))
    if (!inside) closeAll()
  })
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return
    const open = menus.find(menu => menu.open)
    if (!open) return
    open.open = false
    open.querySelector('summary')?.focus()
  })
}
