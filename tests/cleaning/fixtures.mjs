// 出題・汚れのシードだけを固定。通常の抽選と再訪は variety.mjs で検証する。
export function seedDraw(page, draw) {
  return page.addInitScript(value => {
    const original = crypto.getRandomValues.bind(crypto)
    crypto.getRandomValues = array =>
      array instanceof Uint32Array && array.length === 1 ? array.fill(value) : original(array)
  }, draw)
}

// 図鑑から指定機種を全面清拭する。開始済みなら次の1台に予約する。
export async function selectDevice(page, id) {
  await page.getByTestId('collection').click()
  await page.getByRole('searchbox').fill(id)
  await page.getByTestId('card-' + id).click()
  await page.getByTestId('clean-selected').click()
  await page.getByRole('button', { name: '全体に戻す' }).waitFor()
}
export async function startTarget(page) {
  await page.getByRole('button', { name: '拭き残しを拡大' }).click()
  const r = await page.getByTestId('cleaning-canvas').boundingBox()
  await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2)
}

export async function enterNormal(page) {
  await page.getByRole('button', { name: 'じっくりモード', exact: true }).click()
  await page.getByTestId('to-rush').waitFor()
  await page.getByRole('button', { name: '全体に戻す' }).waitFor()
}

export async function leaveRush(page) {
  await page.getByRole('button', { name: 'じっくりモードへ', exact: true }).click()
  await page.getByTestId('to-rush').waitFor()
  await page.getByRole('button', { name: '全体に戻す' }).waitFor()
}
