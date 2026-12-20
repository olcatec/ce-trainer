import {
  mdiCubeOutline,
  mdiHeartFlash,
  mdiHeartPulse,
  mdiLightningBoltOutline,
  mdiLungs,
  mdiRadiologyBox,
  mdiTuneVertical
} from '@mdi/js'
import type { MessageKey } from '@/i18n'
import unreviewed from '../../../scenarios/unreviewed.json'

export type SimulatorId = 'pacemaker' | 'cath' | 'ventilator'
export type SimulatorStatus = 'open' | 'dev' | 'planned'
/**
 * ホームのカード・メニューに出すアプリ。記録の sim に短縮版と採点しない教材を加える。
 * 心カテクイック判定は記録・レベル・バッジが心カテマスターと共通(sim は cath・mode は quick。2026-12-17 オーナー決定)。
 * ペースメーカークイック判定も同じ(sim は pacemaker・mode は quick。2026-12-17)
 * バーチャルペースメーカーは点数・記録の無い教材(2026-12-19)
 */
export type AppId =
  SimulatorId | 'pacemaker-quick' | 'pacemaker-explore' | 'cath-quick' | 'cath-explore'

export interface SimulatorInfo {
  id: AppId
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

/** 公開する順に並べる */
export const SIMULATORS: readonly SimulatorInfo[] = [
  {
    id: 'pacemaker',
    title: 'ペースメーカーマスター',
    audience: 'ペースメーカーチェックを行う技士向け',
    summary: '心内心電図から調律と問題点を見分け、閾値・波高のテストと設定の変更を練習します。',
    status: 'open',
    icon: mdiHeartPulse,
    route: '/pacemaker/',
    screen: {
      src: '/images/pacemaker/programmer.jpg',
      alt: 'ペースメーカーマスターの画面。心電図・心内心電図とマーカー、リードの測定値の推移、電池、イベントを出すプログラマのホーム'
    }
  },
  {
    id: 'pacemaker-quick',
    title: 'ペースメーカークイック判定',
    audience: 'ペースメーカーチェックを行う技士向け',
    summary:
      '心電図・心内心電図とマーカー、リードの推移を見て、起きている現象と対処を数タップで答えるペースメーカーマスターの短縮版です。',
    status: 'open',
    icon: mdiHeartFlash,
    route: '/pacemaker-quick/',
    screen: {
      src: '/images/pacemaker-quick/quick.jpg',
      alt: 'ペースメーカークイック判定の画面。心電図・心内心電図とマーカーの波形、機器の設定とリードの推移、現象の選択肢'
    }
  },
  {
    id: 'pacemaker-explore',
    title: 'バーチャルペースメーカー',
    audience: '心臓の状態とペースメーカーの動きを確かめる',
    summary: '心臓のブロック・自己調律・不応期・閾値を変えて、波形とマーカーがどう変わるか見ます',
    status: 'open',
    icon: mdiTuneVertical,
    route: '/pacemaker/explore/',
    screen: {
      src: '/images/pacemaker/explore.jpg',
      alt: 'バーチャルペースメーカーの画面。プログラマの心内心電図とマーカー、心臓の状態を変えるパネル'
    }
  },
  {
    id: 'cath',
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
  }
]
