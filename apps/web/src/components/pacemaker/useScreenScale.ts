/**
 * 画面の実寸(CSS の 1 px の mm)。ペースメーカーの波形をいつも実寸で描くのに使う
 * (2026-12-20 オーナー決定: バーチャルペースメーカーと症例の練習で同じ)。
 * 端末の種類から推定し、カードに合わせた値があればそれを使う(sim/pacemaker/explore/screenScale.ts)
 */
import { computed, ref, watch } from 'vue'
import {
  estimateMmPerCssPx,
  loadCalibratedMmPerCssPx,
  readScreenInfo,
  saveCalibratedMmPerCssPx
} from '@/sim/pacemaker/explore/screenScale'

export function useScreenScale(apply: (mmPerCssPx: number) => void) {
  const open = ref(false)
  const estimated = ref(0.25)
  const calibrated = ref<number | null>(null)
  const mmPerCssPx = computed(() => calibrated.value ?? estimated.value)
  const storage = (() => {
    try {
      return window.localStorage
    } catch {
      return null
    }
  })()

  /** 推定と覚えた値を読み直す(ブラウザの拡大率を変えると CSS の 1 px の大きさが変わる) */
  function refresh(): void {
    estimated.value = estimateMmPerCssPx(readScreenInfo())
    calibrated.value = loadCalibratedMmPerCssPx(storage, window.devicePixelRatio || 1)
  }

  /** カードに合わせた値を覚える。null で推定に戻す */
  function save(value: number | null): void {
    saveCalibratedMmPerCssPx(storage, value, window.devicePixelRatio || 1)
    calibrated.value = value
    open.value = false
  }

  refresh()
  watch(mmPerCssPx, value => apply(value))
  return { open, estimated, calibrated, mmPerCssPx, refresh, save }
}
