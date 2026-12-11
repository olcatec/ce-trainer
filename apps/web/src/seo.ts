/** 検索エンジン・SNS 向けの共通の値と構造化データ(JSON-LD) */
import { OPERATOR } from '@/site'

export const SITE_NAME = '臨床工学技士の学習シミュレータ'
export const SITE_DESCRIPTION =
  '臨床工学技士のための無料の学習シミュレータ。ペースメーカーチェックを、未知の症例で何度でも練習できます。登録不要・ブラウザだけで動きます。教育用で、医療機器ではありません。'
/** 1200×630 の画像(public/og.png) */
export const OG_IMAGE = '/og.png'

/** SNS で共有したときの画像(1200×630)と、その代替テキスト */
export interface OgImage {
  path: string
  alt: string
}

/** ペースメーカーマスターのページの画像(題・機器の画面・臨床工学技士.com のロゴ。public/images/pacemaker/og-pacemaker-2.png。変えたら名前も変える: SNS が URL ごとに覚えるため) */
export const PACEMAKER_OG_IMAGE: OgImage = {
  path: '/images/pacemaker/og-pacemaker-2.png',
  alt: 'ペースメーカーマスター: 心内心電図・マーカー、リードの測定値、電池、イベントを出す練習用のプログラマの画面'
}

export type JsonLd = Record<string, unknown>

export function organizationLd(site: URL): JsonLd {
  return {
    '@type': 'Organization',
    '@id': new URL('/#organization', site).href,
    name: OPERATOR.legalName,
    alternateName: OPERATOR.nameEn,
    url: 'https://clinicalengineer.jp/',
    email: OPERATOR.email
  }
}

export function websiteLd(site: URL): JsonLd {
  return {
    '@type': 'WebSite',
    '@id': new URL('/#website', site).href,
    name: SITE_NAME,
    url: site.href,
    inLanguage: 'ja',
    description: SITE_DESCRIPTION,
    publisher: { '@id': new URL('/#organization', site).href }
  }
}

/** パンくず。items はトップの次から */
export function breadcrumbLd(site: URL, items: { name: string; path: string }[]): JsonLd {
  const all = [{ name: SITE_NAME, path: '/' }, ...items]
  return {
    '@type': 'BreadcrumbList',
    itemListElement: all.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: new URL(item.path, site).href
    }))
  }
}
