import { describe, expect, it } from 'vitest'
import { offlinePath } from '@/pwa/build'
import { canUpdate } from '@/pwa/update'

describe('オフライン学習の配布対象', () => {
  it.each([
    ['index.html', '/'],
    ['pacemaker\\pm-001\\index.html', '/pacemaker/pm-001/'],
    ['ventilator/vd-001/index.html', '/ventilator/vd-001/'],
    ['cath-quick/index.html', '/cath-quick/'],
    ['cath/explore/index.html', '/cath/explore/'],
    ['cath/cases.json', '/cath/cases.json'],
    ['scenarios/index.json', '/scenarios/index.json'],
    [
      'scenarios/ventilator/model/vt-001@1.a123.json',
      '/scenarios/ventilator/model/vt-001@1.a123.json'
    ],
    ['_astro/worker-22.js', '/_astro/worker-22.js'],
    ['_astro/sim_cath_bg.abc.wasm', '/_astro/sim_cath_bg.abc.wasm'],
    ['_astro/ribs.abc.glb', '/_astro/ribs.abc.glb']
  ])('%s を配信 URL に直す', (file, path) => {
    expect(offlinePath(file)).toBe(path)
  })
  it.each([
    'sw.js',
    'auth/callback/index.html',
    'mypage/index.html',
    'contact/index.html',
    'dev/monitor/index.html',
    'cath/lab/index.html',
    'cath/spike/index.html',
    'cath/capture/index.html',
    'unknown/index.html',
    'scenarios/account/uid.json'
  ])('%s は保存しない', file => {
    expect(offlinePath(file)).toBeNull()
  })
})

describe('更新の切り替え', () => {
  it.each([
    '/pacemaker/pm-002/',
    '/ventilator/vt-001/',
    '/ventilator/vd-005/',
    '/cath/random/',
    '/cath-quick/'
  ])('%s は起動・練習・解答・記録中に切り替えない', path => {
    for (const phase of [undefined, 'loading', 'intro', 'playing', 'findings']) {
      expect(canUpdate(path, phase)).toBe(false)
    }
    expect(canUpdate(path, 'result', true)).toBe(false)
    expect(canUpdate(path, 'result')).toBe(true)
  })
  it('バーチャル冠動脈は閉じるまで使用中とする', () => {
    expect(canUpdate('/cath/explore/')).toBe(false)
  })
  it('ホームと一覧は切り替えられる', () => {
    expect(canUpdate('/')).toBe(true)
    expect(canUpdate('/ventilator/cases/')).toBe(true)
  })
})
