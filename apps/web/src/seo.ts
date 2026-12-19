/** 検索エンジン・SNS 向けの共通の値と構造化データ(JSON-LD) */
import { t } from '@/i18n'
import { CE_SITE_URL, OPERATOR } from '@/site'

export const SITE_NAME = '臨床工学技士の学習シミュレータ'
export const SITE_DESCRIPTION =
  '臨床工学技士のための無料の学習シミュレータ。ペースメーカーチェック・心カテの冠動脈造影の読影・人工呼吸器の管理を、未知の症例で何度でも練習できます。登録不要・ブラウザだけで動きます。教育用で、医療機器ではありません。'
/** 1200×630 の画像(public/og-3.jpg。変えたら名前も変える: SNS が URL ごとに覚えるため) */
export const OG_IMAGE: OgImage = {
  path: '/og-3.jpg',
  alt: t('ペースメーカーチェックと冠動脈造影の読影を練習できるシミュレータの画面')
}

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

export const CATH_OG_IMAGE: OgImage = {
  path: '/images/cath/og-cath-2.jpg',
  alt: t('心カテマスターの画面。冠動脈造影と患者の頭を左にしたCアームの3D')
}

export const CATH_QUICK_OG_IMAGE: OgImage = {
  path: '/images/cath-quick/og-quick.jpg',
  alt: t('心カテクイック判定の画面。2方向の冠動脈造影とCアームの3D')
}

export const PACEMAKER_EXPLORE_OG_IMAGE: OgImage = {
  path: '/images/pacemaker/og-explore.jpg',
  alt: t(
    'バーチャルペースメーカーの画面。プログラマの心内心電図とマーカー、心臓の状態を変えるパネル'
  )
}

export const CATH_EXPLORE_OG_IMAGE: OgImage = {
  path: '/images/cath/og-explore.jpg',
  alt: t('バーチャル冠動脈の画面。区域番号を表示した冠動脈の3Dと造影、Cアームの小窓')
}

/** 人工呼吸器マスターのページの画像(題・病室の 3D・呼吸器の画面・臨床工学技士.com のロゴ。public/images/ventilator/og-ventilator.png。変えたら名前も変える) */
export const VENTILATOR_OG_IMAGE: OgImage = {
  path: '/images/ventilator/og-ventilator.png',
  alt: '人工呼吸器マスター: 病室の 3D(患者・生体情報モニタ・人工呼吸器・電子カルテ)と、波形・ループ・測定値を出す呼吸器の画面'
}

export type JsonLd = Record<string, unknown>

export function organizationLd(site: URL): JsonLd {
  return {
    '@type': 'Organization',
    '@id': new URL('/#organization', site).href,
    name: OPERATOR.legalName,
    alternateName: OPERATOR.nameEn,
    url: CE_SITE_URL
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

/** 操作できる教材のページ。検索エンジンが単独で読んでも運営者を特定できるようにする。 */
export function webApplicationLd(
  site: URL,
  app: { path: string; name: string; description: string; image: OgImage; screenshot: string }
): JsonLd {
  const url = new URL(app.path, site).href
  return {
    '@type': 'WebApplication',
    '@id': url + '#app',
    name: app.name,
    url,
    description: app.description,
    applicationCategory: 'EducationalApplication',
    operatingSystem: 'Any',
    inLanguage: 'ja',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: 0, priceCurrency: 'JPY' },
    audience: { '@type': 'Audience', audienceType: t('臨床工学技士') },
    image: new URL(app.image.path, site).href,
    screenshot: new URL(app.screenshot, site).href,
    publisher: organizationLd(site)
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
