/** 検索エンジン・SNS 向けの共通の値と構造化データ(JSON-LD) */
import { OPERATOR } from '@/site'

export const SITE_NAME = '臨床工学技士の学習シミュレータ'
export const SITE_DESCRIPTION =
  '臨床工学技士のための無料の学習シミュレータ。ペースメーカーチェック・心カテの冠動脈造影の読影・人工呼吸器の管理を、未知の症例で何度でも練習できます。登録不要・ブラウザだけで動きます。教育用で、医療機器ではありません。'
/** 1200×630 の画像(public/og-2.png。変えたら名前も変える: SNS が URL ごとに覚えるため) */
export const OG_IMAGE = '/og-2.png'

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

/** 心カテマスターのページの画像(題・造影の画面・臨床工学技士.com のロゴ。public/images/cath/og-cath.png。変えたら名前も変える) */
export const CATH_OG_IMAGE: OgImage = {
  path: '/images/cath/og-cath.png',
  alt: '心カテマスター: C アームの角度を変えながら見る冠動脈造影と、冠動脈を強調した 3D の練習用の画面'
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
