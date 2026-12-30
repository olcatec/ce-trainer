// node tests/cleaning/play.mjs http://127.0.0.1:9032/
import { enterNormal, seedDraw, selectDevice } from './fixtures.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({
    viewport: { width: 1120, height: 820 },
    deviceScaleFactor: Number(process.env.CLEANING_TEST_DPR ?? 1),
    reducedMotion: 'reduce'
  })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => {
    if (m.type() === 'error') errors.push([m.text(), m.location().url])
  })
  await seedDraw(page, 1)
  await page.goto(new URL('/cleaning/', process.argv[2] ?? 'http://localhost:9000/').href)
  await enterNormal(page)
  const ready = page.getByRole('button', { name: '全体に戻す' })
  await ready.waitFor()
  await selectDevice(page, 'patient-monitor')
  const canvas = page.getByTestId('cleaning-canvas')
  const rect = await canvas.boundingBox()
  assert.ok(rect)
  const tip = page.getByTestId('tip')
  const device = page.getByTestId('device')
  // メニューとTipsの下にある作業領域を基準に支柱や取っ手を狙う。
  const area = await page.getByTestId('cleaning-area').boundingBox()
  const span = area.height
  const move = (x, y) =>
    page.mouse.move(rect.x + rect.width / 2 + x * span, area.y + span / 2 + y * span)
  const stroke = async (x1, x2, y) => {
    await move(x1, y)
    await page.mouse.down()
    await move(x2, y)
    await page.mouse.up()
  }
  const side = face => page.getByTestId('face-' + face)
  const rate = async face => Number(await side(face).getAttribute('data-rate'))
  const rotate = async (dx, dy = 0) => {
    await move(0, 0)
    await page.mouse.down({ button: 'right' })
    await move(dx / span, dy / span)
    await page.mouse.up({ button: 'right' })
  }
  let assisted = false
  const finish = async name => {
    await ready.click()
    await rotate(21, -13)
    const text = await tip.innerText()
    for (const face of ['front', 'right', 'back', 'left', 'top']) {
      if (face !== 'front') await rotate(-175, face === 'top' ? 176 : 0)
      assert.equal(await tip.innerText(), text)
      const pump = name === '輸液ポンプ'
      if (!pump && (face === 'front' || face === 'back')) {
        const beforePost = await rate(face)
        await move(56 / 216, -71 / 216)
        await page.mouse.down()
        assert.match(await page.getByTestId('panel').innerText(), /支柱/)
        assert.match(await page.getByTestId('tool').innerText(), /細部用クロス/)
        if (process.env.CLEANING_SHOTS && name === '生体情報モニタ' && face === 'front')
          await page.screenshot({ path: 'reports/v7-post.png' })
        await page.mouse.up()
        assert.ok((await rate(face)) > beforePost)
        await stroke(-0.32, 0.32, -71 / 216)
        const beforeGrip = await rate('top')
        // 初期倍率を機器の外形に合わせたため、取っ手中央は作業領域の上端から約8%。
        await stroke(-0.32, 0.32, -0.42)
        assert.ok((await rate('top')) > beforeGrip, face + ' grip')
      }
      const step =
        face === 'top'
          ? 0.03
          : pump && face === 'front'
            ? 0.043
            : face === 'back' && !pump
              ? 0.05
              : 0.07
      for (let y = -0.32; y <= 0.41; y += step) {
        await stroke(-0.54, 0.54, y)
        if (!assisted && face === 'top' && (await page.getByTestId('assist').isVisible())) {
          assisted = true
          if (process.env.CLEANING_SHOTS) await page.screenshot({ path: 'reports/v7-guide.png' })
        }
        if ((await device.innerText()) !== name || (await rate(face)) === 1000) break
      }
      if (face !== 'top') {
        assert.equal(await rate(face), 1000, name + ' ' + face)
        assert.equal(await device.innerText(), name)
      }
    }
  }
  assert.equal(await page.locator('button[data-testid^="face-"]').count(), 0)
  assert.equal(await tip.count(), 0)
  await move(-0.3, 0)
  await page.mouse.down()
  const initial = await rate('front')
  await move(0, 0)
  const middle = await rate('front')
  await move(0.3, 0)
  assert.ok(initial > 0 && middle > initial && (await rate('front')) > middle)
  await page.mouse.up()
  assert.equal(await device.innerText(), '生体情報モニタ')
  const first = await tip.innerText()
  assert.equal(await tip.getAttribute('data-tip'), 'history-monitor-wireless')
  assert.match(first, /2004年/)
  const before = await rate('front')
  await rotate(-66, -13)
  await page.waitForTimeout(320)
  assert.equal(await rate('front'), before)
  assert.equal(await rate('right'), 0)
  // 斜めに止めたまま、同じ一筆で正面と右側面の両方を拭く。
  await stroke(-0.55, 0.55, -0.14)
  assert.ok((await rate('front')) > before)
  assert.ok((await rate('right')) > 0)
  assert.equal(await rate('back'), 0)
  assert.equal(await rate('left'), 0)
  await page.getByRole('button', { name: '終了' }).click()
  await page.getByText('清拭を続ける').click()
  assert.equal(await tip.innerText(), first)
  await selectDevice(page, 'infusion-pump')
  await finish('生体情報モニタ')
  await page.getByRole('heading', { name: '輸液ポンプ' }).waitFor({ timeout: 5000 })
  await ready.waitFor()
  assert.match(await page.getByTestId('previous').innerText(), /100.0%/)
  assert.ok(await page.getByTestId('perfect').isVisible())
  assert.equal(await page.getByTestId('combo').innerText(), '1台連続')
  assert.equal(await tip.count(), 0)
  await stroke(-0.25, 0.26, -0.22)
  const secondTip = await tip.innerText()
  assert.notEqual(secondTip, first)
  await selectDevice(page, 'patient-monitor')
  await finish('輸液ポンプ')
  await page.getByTestId('reward').waitFor({ timeout: 5000 })
  await ready.waitFor()
  assert.match(await page.getByTestId('tool').innerText(), /大判クロス/)
  await stroke(-0.29, 0.27, 0.04)
  assert.ok(await tip.isVisible())
  assert.ok(await page.getByTestId('previous').isVisible())
  await page.getByTestId('reward').waitFor({ state: 'hidden' })
  assert.equal(await device.innerText(), '生体情報モニタ')
  assert.equal(await page.getByTestId('combo').innerText(), '2台連続')
  await selectDevice(page, 'defibrillator')
  await finish('生体情報モニタ')
  await page.getByRole('heading', { name: '除細動器' }).waitFor()
  await ready.waitFor()
  assert.equal(assisted, true)
  assert.equal(await page.getByTestId('combo').innerText(), '3台連続')
  assert.ok(await page.getByTestId('bonus').isVisible())
  await stroke(-0.22, 0.09, 0)
  await selectDevice(page, 'infusion-pump')
  await page.getByRole('button', { name: 'スキップして次へ' }).click()
  await page.getByRole('heading', { name: '輸液ポンプ' }).waitFor()
  await ready.waitFor()
  for (const label of ['perfect', 'combo', 'bonus'])
    assert.equal(await page.getByTestId(label).count(), 0)
  await page.getByRole('button', { name: '終了' }).click()
  assert.match(await page.getByTestId('streak-best').innerText(), /最長 3 台連続/)
  const history = page.locator('details').filter({ has: page.getByLabel('面ごとの拭き取り率') })
  assert.equal(await history.count(), 4)
  await history.first().locator('summary').click()
  assert.ok((await history.first().innerText()).includes(first))
  assert.match(await history.first().locator('a').getAttribute('href'), /nihonkohden\.co\.jp/)
  assert.deepEqual(await history.first().locator('dd').allInnerTexts(), Array(5).fill('100.0%'))
  const second = history.nth(1)
  await second.locator('summary').click()
  assert.ok((await second.innerText()).includes(secondTip))
  assert.match(await second.getByTestId('tip-reference').innerText(), /「.+」/)
  const link = second.getByRole('link', { name: '出典を見る' })
  assert.match(await link.getAttribute('href'), /^https:\/\//)
  await history.last().locator('summary').click()
  const partialRates = await history.last().locator('dd').allInnerTexts()
  assert.notEqual(partialRates[0], '0.0%')
  assert.deepEqual(partialRates.slice(1), Array(4).fill('0.0%'))
  assert.deepEqual(errors, [])
  console.log(
    '左ドラッグの途中経過、右ドラッグ後の斜め2面、上面を含む5面清拭、Tips、大判クロス、仕上げアシスト、3台連続のボーナス、途中確定、5台目の搬入 OK'
  )
} finally {
  await browser.close()
}
