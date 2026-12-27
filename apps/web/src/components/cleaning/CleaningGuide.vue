<script setup lang="ts">
import { computed } from 'vue'
import {
  mdiMagnifyPlusOutline,
  mdiArrowLeft,
  mdiArrowRight,
  mdiArrowUp,
  mdiArrowDown,
  mdiGestureTwoTap,
  mdiRotate3dVariant,
  mdiTarget
} from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { t } from '@/i18n'
import type { Direction } from '@/sim/cleaning/guidance'

const props = defineProps<{
  direction?: Direction
  grip?: 'front' | 'back'
  gesture: boolean
  top: boolean
}>()
const hints = {
  left: [mdiArrowLeft, '左へ回す'],
  right: [mdiArrowRight, '右へ回す'],
  up: [mdiArrowUp, '上へ傾ける'],
  down: [mdiArrowDown, '下へ傾ける'],
  target: [mdiTarget, '光る部分を拭こう'],
  zoom: [mdiMagnifyPlusOutline, '拭き残しを拡大']
} as const
const hint = computed(() => (props.direction ? hints[props.direction] : undefined))
const gripText = computed(() =>
  props.grip
    ? t(props.grip === 'front' ? '取っ手の裏（手前側）を拡大' : '取っ手の裏（奥側）を拡大')
    : ''
)
</script>
<template>
  <span
    v-if="direction || grip"
    role="status"
    data-testid="assist"
    :data-direction="direction"
    class="pointer-events-none absolute left-0 top-2 landscape:lg:top-4 flex items-center gap-1.5 rounded-xl border border-amber-400 bg-amber-50/95 px-2.5 py-1.5 text-xs font-bold whitespace-nowrap text-amber-950 shadow-sm"
  >
    <SvgIcon v-if="hint" :path="hint[0]" :size="18" />
    <span class="text-left">
      <span v-if="hint" class="block">{{ t(hint[1]) }}</span>
      <span v-if="gripText" class="block text-[10px] font-medium">{{ gripText }}</span>
    </span>
  </span>
  <div
    v-else-if="top"
    class="pointer-events-none absolute inset-x-0 top-14 flex justify-center sm:top-2"
    role="status"
  >
    <div
      class="flex items-center gap-1.5 rounded-full bg-sim-950/90 px-3 py-2 text-xs font-bold text-white"
    >
      <SvgIcon :path="mdiRotate3dVariant" :size="18" />
      <span class="pointer-coarse:hidden">{{ t('右ドラッグで下に回して上面を拭こう') }}</span>
      <span class="hidden pointer-coarse:inline">{{ t('「上面」を押して拭こう') }}</span>
    </div>
  </div>
  <div
    v-else-if="gesture"
    data-testid="gesture-hint"
    role="status"
    class="pointer-events-none absolute top-14 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-white/90 px-2 py-1 text-xs font-bold whitespace-nowrap text-sim-900 shadow-sm landscape:sm:top-2"
  >
    <SvgIcon :path="mdiGestureTwoTap" :size="16" />
    {{ t('2本指で回転・ズーム') }}
  </div>
</template>
