import { describe, expect, it } from 'vitest'
import { offlinePath } from '@/pwa/build'
import { canUpdate } from '@/pwa/updateSafety'

describe('オフライン学習の配布対象', () => {
  it.each([
    ['index.html', '/'],
    ['pacemaker\\pm-001\\index.html', '/pacemaker/pm-001/'],
    ['ventilator/vd-001/index.html', '/ventilator/vd-001/'],
    ['cath-quick/index.html', '/cath-quick/'],
    ['pacemaker-quick/index.html', '/pacemaker-quick/'],
    ['cleaning/index.html', '/cleaning/'],
    ['cleaning/cases.json', '/cleaning/cases.json'],
    ['cath/explore/index.html', '/cath/explore/'],
    ['pacemaker/explore/index.html', '/pacemaker/explore/'],
    ['request/index.html', '/request/'],
    ['images/request/owl.webp', '/images/request/owl.webp'],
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
    'images/request/og-request-4.png',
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
  it.each(['playing', 'findings'])('%s の最中は切り替えない', phase => {
    expect(canUpdate(phase)).toBe(false)
    expect(canUpdate(phase, false, 30 * 60 * 1000 - 1)).toBe(false)
    expect(canUpdate(phase, false, 30 * 60 * 1000)).toBe(true)
    expect(canUpdate(phase, true, 60 * 60 * 1000)).toBe(false)
  })
  it.each([undefined, 'loading', 'intro', 'result', 'failed'])(
    '%s は保存中だけ切り替えを保留する',
    phase => {
      expect(canUpdate(phase)).toBe(true)
      expect(canUpdate(phase, true)).toBe(false)
    }
  )
})
