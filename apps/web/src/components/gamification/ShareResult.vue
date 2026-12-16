<script setup lang="ts">
/**
 * プレイの結果を共有するボタン(シミュレータに依らない。2026-12-11 オーナー決定: 文+リンク+画像・リンクは同じ症例)。
 * スマホは端末の共有のメニュー(画像も渡す)。パソコンは X・LINE・コピー・画像の保存のメニュー
 */
import { mdiContentCopy, mdiDownload, mdiShareVariant } from '@mdi/js'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import type { ScoreResult, SimGamification } from '@/gamification/types'
import { useT } from '@/i18n'
import { track } from '@/scripts/analytics'
import { renderResultImage } from '@/share/resultImage'
import {
  lineShareUrl,
  shareFileName,
  shareText,
  xShareUrl,
  type ShareContent
} from '@/share/shareResult'

import { DIFFICULTY_LABEL } from '@/gamification/difficulty'

const props = defineProps<{
  gamification: SimGamification<never>
  caseId: string
  result: ScoreResult
}>()
const t = useT()

const content = computed<ShareContent>(() => ({
  simLabel: t(props.gamification.label),
  hashtag: props.gamification.hashtag,
  caseId: props.caseId,
  url: new URL(props.gamification.casePath(props.caseId), location.origin).href,
  points: props.result.points,
  stars: props.result.stars,
  level: t(DIFFICULTY_LABEL[props.result.difficulty])
}))

const open = ref(false)
const copied = ref(false)
const root = ref<HTMLElement | null>(null)
let _image: Promise<Blob> | null = null

/** 画像は先に作っておく(押してから作ると、端末の共有を開く許可が切れることがある) */
function _imageBlob(): Promise<Blob> {
  _image ??= renderResultImage(content.value, {
    siteName: t('臨床工学技士の学習シミュレータ'),
    stars: props.gamification.starLabels.map((label, index) => ({
      label: t(label),
      met: props.result.starsMet[index] ?? false
    })),
    picture: props.gamification.shareImage,
    logo: '/images/brand/cecom-white.webp',
    host: location.host
  })
  return _image
}

const _track = (method: string) =>
  track('share', { method, sim: props.gamification.sim, scenario_id: props.caseId })

/** 指で操る端末で、共有のメニューを持つとき */
const _native = () =>
  typeof navigator.share === 'function' && window.matchMedia?.('(pointer: coarse)').matches

async function share(): Promise<void> {
  if (!_native()) {
    open.value = !open.value
    return
  }
  const base = { title: t(props.gamification.label), text: shareText(content.value) }
  let data: ShareData = { ...base, url: content.value.url }
  try {
    // 画像を作れなくても(古い端末のメモリ不足など)、文とリンクは共有する
    const blob = await Promise.race([
      _imageBlob().catch(() => null),
      new Promise<null>(r => setTimeout(r, 300, null))
    ])
    if (blob) {
      const file = new File([blob], shareFileName(content.value), { type: 'image/png' })
      // 画像を付けると URL を落とす共有の先があるので、文の終わりにも URL を入れる
      const withFile = { ...base, text: `${base.text}\n${content.value.url}`, files: [file] }
      if (navigator.canShare?.(withFile)) data = withFile
    }
    await navigator.share(data)
    _track('native')
  } catch (error) {
    if ((error as Error)?.name !== 'AbortError') open.value = true
  }
}

async function copy(): Promise<void> {
  try {
    await navigator.clipboard.writeText(`${shareText(content.value)}\n${content.value.url}`)
    copied.value = true
    _track('copy')
    setTimeout(() => (copied.value = false), 2000)
  } catch {
    copied.value = false
  }
}

async function saveImage(): Promise<void> {
  const blob = await _imageBlob()
  const href = URL.createObjectURL(blob)
  const link = Object.assign(document.createElement('a'), {
    href,
    download: shareFileName(content.value)
  })
  link.click()
  setTimeout(() => URL.revokeObjectURL(href), 1000)
  _track('image')
}

function _close(event: Event): void {
  if (
    event instanceof KeyboardEvent
      ? event.key === 'Escape'
      : !root.value?.contains(event.target as Node)
  )
    open.value = false
}
onMounted(() => {
  document.addEventListener('pointerdown', _close)
  document.addEventListener('keydown', _close)
  const prepare = () => void _imageBlob().catch(() => (_image = null))
  if ('requestIdleCallback' in window) window.requestIdleCallback(prepare)
  else setTimeout(prepare, 200)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', _close)
  document.removeEventListener('keydown', _close)
})

const ITEM =
  'flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-100'
</script>

<template>
  <div ref="root" class="relative">
    <button
      type="button"
      class="inline-flex items-center gap-1.5 rounded-xl border border-teal-700 px-3 py-1.5 text-sm font-bold text-teal-700 hover:bg-teal-50"
      :aria-expanded="open"
      aria-haspopup="menu"
      data-testid="share-button"
      @click="share"
    >
      <SvgIcon :path="mdiShareVariant" :size="18" />
      {{ t('結果を共有') }}
    </button>
    <div
      v-if="open"
      role="menu"
      class="absolute right-0 z-20 mt-1 w-56 rounded-xl border border-slate-200 bg-white p-1 shadow-lg"
      data-testid="share-menu"
    >
      <a
        role="menuitem"
        :href="xShareUrl(content)"
        target="_blank"
        rel="noopener noreferrer"
        :class="ITEM"
        data-testid="share-x"
        @click="_track('x')"
      >
        <span class="font-num w-[18px] text-center font-bold" aria-hidden="true">X</span>
        {{ t('X で共有') }}
      </a>
      <a
        role="menuitem"
        :href="lineShareUrl(content)"
        target="_blank"
        rel="noopener noreferrer"
        :class="ITEM"
        data-testid="share-line"
        @click="_track('line')"
      >
        <span class="w-[18px] text-center text-[10px] font-bold text-[#06c755]" aria-hidden="true"
          >LINE</span
        >
        {{ t('LINE で送る') }}
      </a>
      <button type="button" role="menuitem" :class="ITEM" data-testid="share-copy" @click="copy">
        <SvgIcon :path="mdiContentCopy" :size="18" class="text-slate-500" />
        {{ copied ? t('コピーしました') : t('文とリンクをコピー') }}
      </button>
      <button
        type="button"
        role="menuitem"
        :class="ITEM"
        data-testid="share-image"
        @click="saveImage"
      >
        <SvgIcon :path="mdiDownload" :size="18" class="text-slate-500" />
        {{ t('画像を保存') }}
      </button>
    </div>
  </div>
</template>
