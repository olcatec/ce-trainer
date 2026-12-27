/** 実際の端末には追加せず、ブラウザのインストール用イベントを再現する。 */
import assert from 'node:assert/strict'

/** 通信を止めた後も、各 OS が参照するサイズの画像を読み込めること。 */
export async function checkInstallIcons(home) {
  const icons = await home.evaluate(async () => {
    const manifest = await (await fetch(document.querySelector('link[rel="manifest"]').href)).json()
    const images = [
      ...manifest.icons,
      { src: document.querySelector('link[rel="apple-touch-icon"]').href, sizes: '180x180' }
    ]
    return Promise.all(
      images.map(async ({ src, sizes, purpose }) => {
        const icon = new Image()
        icon.src = src
        await icon.decode()
        return { sizes, purpose, actual: icon.naturalWidth + 'x' + icon.naturalHeight }
      })
    )
  })
  for (const icon of icons) assert.equal(icon.actual, icon.sizes)
  assert(icons.some(icon => icon.purpose === 'maskable' && icon.actual === '512x512'))
  console.log('offline install icons OK')
}

export async function checkInstallTip(home) {
  const initial = home.viewportSize()
  const tip = home.locator('[data-install-tip]')
  const action = home.locator('[data-install-action]')
  await home.setViewportSize({ width: 320, height: 568 })
  await tip.waitFor()
  const box = await tip.boundingBox()
  const start = await home.getByTestId('hero-start').boundingBox()
  assert(box.y + box.height <= start.y)
  await home.setViewportSize({ width: 390, height: 844 })
  await home.getByTestId('phone-menu').click()
  await tip.waitFor({ state: 'hidden' })
  await home.keyboard.press('Escape')
  await tip.waitFor()
  const notice = home.locator('[data-update-notice]')
  await notice.evaluate(el => {
    el.hidden = false
  })
  await tip.waitFor({ state: 'hidden' })
  await notice.evaluate(el => {
    el.hidden = true
  })
  await tip.waitFor()

  await home.getByTestId('hero-start').click()
  await tip.waitFor({ state: 'hidden' })
  await home.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  await tip.waitFor()
  const prompt = () =>
    home.evaluate(() => {
      const event = new Event('beforeinstallprompt', { cancelable: true })
      event.prompt = async () => {
        window.prompts = (window.prompts ?? 0) + 1
      }
      window.dispatchEvent(event)
    })
  await prompt()
  await action.click()
  assert.equal(await home.evaluate(() => window.prompts), 1)
  assert.equal(await tip.isVisible(), false)
  await home.goto(new URL('/', home.url()).href)
  await home.locator('[data-offline-learning]').waitFor()
  await prompt()
  assert.equal(await tip.isVisible(), false)
  assert.equal(await home.locator('[data-install-prompt]').isVisible(), true)
  await home.evaluate(() => window.dispatchEvent(new Event('appinstalled')))
  assert.equal(await home.locator('[data-install]').isVisible(), false)
  await home.setViewportSize(initial)
  console.log('home install hint, dismissal and native prompt OK')
}
