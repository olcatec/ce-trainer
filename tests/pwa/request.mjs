/** ビルドしたフォームを検査する。送信先を差し替え、Firestore に書き込まない。 */
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { serveBuild } from './server.mjs'

const { url, close } = await serveBuild('apps/web/dist')
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ serviceWorkers: 'block' })
  await page.route('https://**', route => route.abort())
  await page.route('**/inquiry.*.js', route =>
    route.fulfill({
      contentType: 'text/javascript',
      body: 'export async function submitInquiry(input) { window.submitted = input }'
    })
  )
  const field = key => page.getByTestId('contact-' + key)
  for (const [path, name, expectedPage] of [
    ['/request/', '', '/request/'],
    ['/request/', 'CE', '/request/#credit'],
    ['/contact/?from=/request/%23credit', 'CE', '/request/']
  ]) {
    await page.goto(url + path)
    await page.locator('astro-island:not([ssr]) [data-testid="contact-email"]').waitFor()
    const request = path === '/request/'
    assert.equal(await page.getByText('必須', { exact: true }).count(), request ? 2 : 0)
    await field('agree').check()
    await field('message').fill('　 ')
    await field('submit').click()
    for (const key of ['email', 'message']) {
      assert.equal(await field(key).getAttribute('aria-invalid'), 'true')
    }
    if (name) {
      await field('name').fill(name)
      if (request) {
        assert(await field('submit').isDisabled())
        await field('agree').check()
      }
    }
    await field('email').fill('test@example.org')
    await field('message').fill('test')
    await field('submit').click()
    await field('sent').waitFor()
    const submitted = await page.evaluate(() => window.submitted)
    assert.equal(submitted.page, expectedPage)
    assert.equal(submitted.category, request ? 'request' : 'bug')
    assert.equal(submitted.name, name)
  }
} finally {
  await browser.close()
  close()
}
