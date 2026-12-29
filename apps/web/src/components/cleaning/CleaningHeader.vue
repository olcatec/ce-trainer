<script setup lang="ts">
import { onUnmounted, ref, watch } from 'vue'
import {
  mdiFullscreen,
  mdiFullscreenExit,
  mdiFlagCheckered,
  mdiBookOpenPageVariant,
  mdiMenu
} from '@mdi/js'
import { t } from '@/i18n'
import SvgIcon from '@/components/ui/SvgIcon.vue'
const props = defineProps<{ live: boolean; expanded: boolean; racing: boolean; running: boolean }>()
const emit = defineEmits<{
  open: [name: 'collection' | 'events' | 'summary']
  expand: []
  normal: []
}>()
const confirming = ref(false)
let timeout: number | undefined
const button =
  'flex min-h-10 min-w-9 shrink-0 items-center justify-center gap-1 rounded-xl px-1 text-xs font-bold hover:bg-white/15 sm:px-3 sm:text-sm'
function cancel() {
  clearTimeout(timeout)
  confirming.value = false
}
function leave() {
  if (!props.running || confirming.value) {
    cancel()
    emit('normal')
    return
  }
  confirming.value = true
  timeout = window.setTimeout(cancel, 3000)
}
watch(() => props.running, cancel)
onUnmounted(cancel)
</script>
<template>
  <header class="flex items-center px-1 py-0.5 text-white sm:gap-1 sm:px-3">
    <h1 class="sr-only">{{ t('機器清拭マスター') }}</h1>
    <slot />
    <button
      v-if="!running"
      data-testid="collection"
      :aria-label="t('ピカピカ図鑑')"
      :disabled="!live"
      @click="$emit('open', 'collection')"
      :class="button"
      class="text-sim-100"
      :title="t('ピカピカ図鑑')"
    >
      <SvgIcon :path="mdiBookOpenPageVariant" :size="20" /><span
        class="hidden min-[430px]:inline"
        >{{ t('図鑑') }}</span
      >
    </button>
    <button
      v-if="!running"
      data-testid="events"
      :disabled="!live"
      :class="button"
      :aria-label="t('メニュー')"
      :title="t('メニュー')"
      @click="$emit('open', 'events')"
    >
      <SvgIcon :path="mdiMenu" :size="22" /><span class="hidden md:inline">{{
        t('メニュー')
      }}</span>
    </button>
    <button
      class="hidden md:grid size-9 shrink-0 place-items-center rounded-xl hover:bg-white/15"
      :aria-label="t(expanded ? '全画面を終える' : '全画面で表示')"
      :title="t(expanded ? '全画面を終える' : '全画面で表示')"
      @click="$emit('expand')"
    >
      <SvgIcon :path="expanded ? mdiFullscreenExit : mdiFullscreen" :size="22" />
    </button>
    <button
      v-if="racing"
      :class="[button, confirming ? 'bg-rose-700' : 'bg-white/10']"
      class="px-2"
      :disabled="!live"
      data-testid="leave-rush"
      @click="leave"
    >
      {{ t(!running ? 'じっくりモードへ' : confirming ? '記録せず終了' : 'リタイア') }}
    </button>
    <button v-else :class="button" class="px-2" :disabled="!live" @click="$emit('open', 'summary')">
      <SvgIcon class="hidden sm:inline" :path="mdiFlagCheckered" :size="16" />{{ t('終了') }}
    </button>
  </header>
</template>
