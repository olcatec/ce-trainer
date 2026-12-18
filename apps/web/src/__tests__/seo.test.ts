import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  breadcrumbLd,
  CATH_EXPLORE_OG_IMAGE,
  CATH_OG_IMAGE,
  CATH_QUICK_OG_IMAGE,
  OG_IMAGE,
  organizationLd,
  PACEMAKER_OG_IMAGE,
  VENTILATOR_OG_IMAGE,
  webApplicationLd,
  websiteLd
} from '@/seo'

const _site = new URL('https://apps.clinicalengineer.jp/')

describe('検索とSNS共有', () => {
  it('教材だけを取得しても、運営者と画像を絶対URLで参照できる', () => {
    const app = webApplicationLd(_site, {
      path: '/cath-quick/',
      name: '心カテクイック判定',
      description: '冠動脈造影の読影練習',
      image: CATH_QUICK_OG_IMAGE,
      screenshot: '/images/cath-quick/quick.jpg'
    })
    expect(app).toMatchObject({
      '@type': 'WebApplication',
      url: 'https://apps.clinicalengineer.jp/cath-quick/',
      image: new URL(CATH_QUICK_OG_IMAGE.path, _site).href,
      screenshot: 'https://apps.clinicalengineer.jp/images/cath-quick/quick.jpg',
      publisher: organizationLd(_site)
    })
    expect(websiteLd(_site).publisher).toEqual({ '@id': organizationLd(_site)['@id'] })
  })

  it('共有画像に説明があり、心カテの3画面でそれぞれの画像を使える', () => {
    const images = [
      OG_IMAGE,
      CATH_OG_IMAGE,
      CATH_QUICK_OG_IMAGE,
      CATH_EXPLORE_OG_IMAGE,
      PACEMAKER_OG_IMAGE,
      VENTILATOR_OG_IMAGE
    ]
    expect(new Set(images.map(image => image.path)).size).toBe(images.length)
    for (const image of images) {
      expect(image.alt.trim()).not.toBe('')
      expect(existsSync(new URL('../../public' + image.path, import.meta.url)), image.path).toBe(
        true
      )
    }
  })

  it('パンくずはホームから表示中のページまでの順に並ぶ', () => {
    const trail = breadcrumbLd(_site, [
      { name: '心カテマスター', path: '/cath/' },
      { name: 'バーチャル冠動脈', path: '/cath/explore/' }
    ])
    expect(trail.itemListElement).toMatchObject([
      { position: 1, item: _site.href },
      { position: 2, item: 'https://apps.clinicalengineer.jp/cath/' },
      { position: 3, item: 'https://apps.clinicalengineer.jp/cath/explore/' }
    ])
  })
})
