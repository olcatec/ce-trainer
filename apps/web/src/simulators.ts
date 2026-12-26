import {
  mdiCubeOutline,
  mdiHeartFlash,
  mdiHeartPulse,
  mdiLightningBoltOutline,
  mdiLungs,
  mdiRadiologyBox,
  mdiSprayBottle,
  mdiTuneVertical
} from '@mdi/js'
import type { MessageKey } from '@/i18n'
import { cleaningAssets } from '@/sim/cleaning/assets'
import { DEVICES } from '@/sim/cleaning/devices'
import unreviewed from '../../../scenarios/unreviewed.json'

export type SimulatorId = 'pacemaker' | 'cath' | 'ventilator' | 'cleaning'
export type SimulatorStatus = 'open' | 'dev' | 'planned'
/**
 * ホームのカード・メニューに出すアプリ。記録の sim に短縮版と採点しない教材を加える。
 * 心カテクイック判定は記録・レベル・バッジが心カテマスターと共通(sim は cath・mode は quick。2026-12-17 オーナー決定)。
 * ペースメーカクイック判定も同じ(sim は pacemaker・mode は quick。2026-12-17)
 * バーチャルペースメーカプログラマは点数・記録の無い教材(2026-12-19)
 */
export type AppId =
  SimulatorId | 'pacemaker-quick' | 'pacemaker-explore' | 'cath-quick' | 'cath-explore'

/**
 * 分野のタグ(2026-12-23 オーナー決定: アプリにタグを付けて、ホームの一覧を絞り込めるように)。
 * 名前は臨床工学技士.com の研修会のカテゴリのタグと同じ。id は臨床工学技士.com の分野のページ(/guide/work/{slug}/)の slug。
 * 絞り込みに出すのはアプリのあるタグだけ(fieldTagsInUse)。アプリには分野を 1 つずつ付ける
 */
export const FIELD_TAGS = [
  { id: 'arrhythmia', label: '不整脈治療' },
  { id: 'catheter', label: '心・血管カテーテル治療' },
  { id: 'respiratory', label: '人工呼吸' },
  { id: 'equipment-management', label: '医療機器管理' }
] as const satisfies readonly { id: string; label: MessageKey }[]

export type FieldTagId = (typeof FIELD_TAGS)[number]['id']
export type FieldTag = (typeof FIELD_TAGS)[number]

export interface SimulatorInfo {
  id: AppId
  /** 分野のタグ(FIELD_TAGS の id) */
  tags: readonly FieldTagId[]
  title: MessageKey
  audience: MessageKey
  summary: MessageKey
  status: SimulatorStatus
  icon: string
  /** 開けるようになったシミュレータだけが持つ */
  route?: string
  /** ホームのカードに出す画面の画像 */
  screen: { src: string; alt: MessageKey }
}

/** カードの画像枠の大きさ(どのアプリも同じ) */
export const SCREEN_SIZE = { width: 1232, height: 725 } as const

/**
 * 人工呼吸器マスターを開くか。監修が済むまでは本番(PUBLIC_DEPLOY_ENV=production のビルド)に出さず、
 * テスト系と手元のビルドでだけ開く。本番のビルドでは /ventilator/ のページも作らない(pages/ventilator/ の各ページ)。
 * 監修の前の sim の一覧は scenarios/unreviewed.json の 1 か所(症例の JSON を書き出さないのも同じ一覧。
 * scripts/build-scenarios.mjs)。監修が済んだら、そこから外す
 */
export const VENTILATOR_OPEN =
  import.meta.env.PUBLIC_DEPLOY_ENV !== 'production' ||
  !(unreviewed.sims as string[]).includes('ventilator')

// CGの利用条件を確認するまでは、モデルを取り込んだ手元の環境でのみ表示する。
export const CLEANING_OPEN =
  import.meta.env.PUBLIC_DEPLOY_ENV !== 'production' &&
  !!cleaningAssets['./models/preview.webp'] &&
  DEVICES.every(id => !!cleaningAssets['./models/' + id + '.glb'])

/** 公開する順に並べる */
export const SIMULATORS: readonly SimulatorInfo[] = [
  {
    id: 'pacemaker',
    tags: ['arrhythmia'],
    title: 'ペースメーカマスター',
    audience: 'ペースメーカチェックを行う技士向け',
    summary: '心内心電図から調律と問題点を見分け、閾値・波高のテストと設定の変更を練習します。',
    status: 'open',
    icon: mdiHeartPulse,
    route: '/pacemaker/',
    screen: {
      src: '/images/pacemaker/programmer.jpg',
      alt: 'ペースメーカマスターの画面。心電図・心内心電図とマーカー、リードの測定値の推移、電池、イベントを出すプログラマのホーム'
    }
  },
  {
    id: 'pacemaker-quick',
    tags: ['arrhythmia'],
    title: 'ペースメーカクイック判定',
    audience: 'ペースメーカチェックを行う技士向け',
    summary:
      '心電図・心内心電図とマーカー、リードの推移を見て、起きている現象と対処を数タップで答えるペースメーカマスターの短縮版です。',
    status: 'open',
    icon: mdiHeartFlash,
    route: '/pacemaker-quick/',
    screen: {
      src: '/images/pacemaker-quick/quick.jpg',
      alt: 'ペースメーカクイック判定の画面。心電図・心内心電図とマーカーの波形、機器の設定とリードの推移、現象の選択肢'
    }
  },
  {
    id: 'pacemaker-explore',
    tags: ['arrhythmia'],
    title: 'バーチャルペースメーカプログラマ',
    audience: '心臓の状態とペースメーカの動きを確かめる',
    summary: '心臓のブロック・自己調律・不応期・閾値を変えて、波形とマーカーがどう変わるか見ます',
    status: 'open',
    icon: mdiTuneVertical,
    route: '/pacemaker/explore/',
    screen: {
      src: '/images/pacemaker/explore.jpg',
      alt: 'バーチャルペースメーカプログラマの画面。心内心電図とマーカー、心臓の状態を変えるパネル'
    }
  },
  {
    id: 'cath',
    tags: ['catheter'],
    title: '心カテマスター',
    audience: 'カテ室で働く技士向け',
    summary:
      '冠動脈造影の動画を、C アームの角度を変えながら見て、責任病変の区域・狭窄度・病変の所見を答えます。',
    status: 'open',
    icon: mdiRadiologyBox,
    route: '/cath/',
    screen: {
      src: '/images/cath/angio.jpg',
      alt: '心カテマスターの画面。冠動脈造影の透視と、患者と C アームの 3D、C アームの角度と左右のカテーテルの操作'
    }
  },
  {
    id: 'cath-quick',
    tags: ['catheter'],
    title: '心カテクイック判定',
    audience: 'カテ室で働く技士向け',
    summary:
      '病変がよく見える 2 方向の造影を並べて出題。見たらすぐ、区域・狭窄度・所見を数タップで答える心カテマスターの短縮版です。',
    status: 'open',
    icon: mdiLightningBoltOutline,
    route: '/cath-quick/',
    screen: {
      src: '/images/cath-quick/quick.jpg',
      alt: '心カテクイック判定の画面。病変がよく見える 2 方向の冠動脈造影を並べ、患者と C アームの 3D と角度のボタン'
    }
  },
  {
    id: 'cath-explore',
    tags: ['catheter'],
    title: 'バーチャル冠動脈',
    audience: '100万通りの冠動脈走行をシミュレーション',
    summary: '造影と 3D を並べ、好きな場所に病変を置いて見比べます',
    status: 'open',
    icon: mdiCubeOutline,
    route: '/cath/explore/',
    screen: {
      src: '/images/cath/explore.jpg',
      alt: 'バーチャル冠動脈の画面。区域番号を表示した冠動脈の3Dと造影、Cアームの小窓'
    }
  },
  {
    id: 'ventilator',
    tags: ['respiratory'],
    title: '人工呼吸器マスター',
    audience: '人工呼吸器の管理・RST に関わる技士向け',
    summary:
      '生体情報モニタ・呼吸器の画面・患者の様子・検査から問題を見つけ、設定と回路を直す練習をします。',
    icon: mdiLungs,
    screen: {
      src: '/images/ventilator/room.jpg',
      alt: '人工呼吸器マスターの画面。病室の 3D に、患者と生体情報モニタ・人工呼吸器・電子カルテ・輸液ポンプ'
    },
    // 2026-12-16 に監修が済み、0.10.0 で公開した(オーナー判断)
    ...(VENTILATOR_OPEN ? { status: 'open', route: '/ventilator/' } : { status: 'planned' })
  },
  ...(CLEANING_OPEN
    ? [
        {
          id: 'cleaning',
          tags: ['equipment-management'],
          title: '機器清拭マスター',
          audience: '機器管理を楽しく学びたい人向け',
          summary:
            '60秒の返却ラッシュで、何台拭ける？ ラッシュでも通常清拭でも、3Dの医療機器を100%拭いてピカピカ図鑑に登録しよう。',
          status: 'dev',
          icon: mdiSprayBottle,
          route: '/cleaning/',
          screen: { src: cleaningAssets['./models/preview.webp']!, alt: '機器清拭マスターの画面' }
        } satisfies SimulatorInfo
      ]
    : [])
]

/** 一覧に出すアプリに付いているタグだけを、FIELD_TAGS の順に返す(アプリの無いタグは絞り込みに出さない) */
export function fieldTagsInUse(sims: readonly SimulatorInfo[] = SIMULATORS): FieldTag[] {
  const used = new Set(sims.flatMap(sim => sim.tags))
  return FIELD_TAGS.filter(tag => used.has(tag.id))
}
