/**
 * 検査のレントゲンの画像(docs/specs/ventilator-screen.md「レントゲン」)。
 * 記録の中身(胸部の状態の写し)が届いたら、記録ごとに 1 回だけ描いて画像(JPEG の data URL)にし、とっておく。
 * プレイ中に今の肺を毎フレーム描くことはしない。終えたときの胸部の状態(chest_view)も、結果の画面のために 1 枚描く。
 * 描くのは借りた three.js のレンダラー(ベッドサイドの 3D のもの。RendererLender)。貸せるレンダラーが無い間
 * (コンテキストを失っている間)は待つだけで、新しいコンテキストは作らない。3D を始められなかったときは失敗にする(failed)
 */
import { ref, shallowRef } from 'vue'
import type { RendererLender } from '@/sim/shared/xray/rendererLender'
import type { ChestView } from '@/sim/ventilator/questionTypes'
import {
  loadRadiographAssets,
  pixelsToDataUrl,
  renderRadiograph
} from '@/sim/ventilator/xray/chestRadiograph'

/** 終えたときの胸部の状態の画像を待つ長さ(ms)。過ぎたら画像なしで結果へ進む */
const _FINAL_WAIT_MS = 4000
/** 粒の乱数の種: 記録は番号 + 1、終えたときの絵はこの値 */
const _FINAL_SEED = 1000

export function useChestXrays(lender: RendererLender) {
  /** 記録の番号 → 画像 */
  const images = shallowRef<Record<number, string>>({})
  /** 終えたときの胸部の状態の画像 */
  const finalImage = ref<string | null>(null)
  /** 画像を作れなかった(この端末で X 線の描画ができない・素材を読めない) */
  const failed = ref(false)
  let _generation = 0

  async function _draw(chest: ChestView, seed: number): Promise<string | null> {
    const generation = _generation
    try {
      const assets = await loadRadiographAssets()
      // 素材を読んでいる間にやり直した・画面を離れたなら、借りずにやめる
      if (generation !== _generation) return null
      const gray = await lender.borrow(renderer => renderRadiograph(renderer, assets, chest, seed))
      return generation === _generation ? pixelsToDataUrl(gray) : null
    } catch (error) {
      // 取り下げ(画面を離れた・やり直した)は失敗にしない
      if (generation === _generation && !(error instanceof Error && error.message === 'canceled'))
        failed.value = true
      return null
    }
  }

  /** 届いた記録を描く(届いた順に 1 枚ずつ) */
  function addRecords(records: { index: number; chest: ChestView }[]): void {
    for (const { index, chest } of records) {
      void _draw(chest, index + 1).then(url => {
        if (url) images.value = { ...images.value, [index]: url }
      })
    }
  }

  /** 終えたときの胸部の状態を描く。描けるまで(長くても _FINAL_WAIT_MS)待つ */
  async function drawFinal(chest: ChestView | null): Promise<void> {
    finalImage.value = null
    if (!chest) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const url = await Promise.race([
      _draw(chest, _FINAL_SEED),
      new Promise<null>(resolve => {
        timer = setTimeout(() => resolve(null), _FINAL_WAIT_MS)
      })
    ])
    clearTimeout(timer)
    finalImage.value = url
  }

  /** やり直すとき・画面を離れるとき: 待っている仕事を取り下げ、画像を捨てる */
  function reset(): void {
    _generation++
    lender.cancel()
    images.value = {}
    finalImage.value = null
    failed.value = false
  }

  /** 結果の画面へ進むとき: 描き終えていない仕事だけ取り下げる(できた画像は残す) */
  function settle(): void {
    _generation++
    lender.cancel()
  }

  return { images, finalImage, failed, addRecords, drawFinal, reset, settle }
}
