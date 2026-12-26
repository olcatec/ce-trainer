<script setup lang="ts">
import { computed } from 'vue'
import { mdiCheckCircle } from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { t } from '@/i18n'
import { FACE_LABELS, type Face } from '@/sim/cleaning/faces'
import type { Board } from '@/sim/cleaning/board'

const props = defineProps<{ faces: Board['faces']; viewpoint: Face; hunt: boolean }>()
defineEmits<{ look: [face: Face] }>()
const order: Face[] = ['front', 'left', 'back', 'right', 'top']
const places = computed(() =>
  order.flatMap(face => {
    const side = props.faces.find(item => item.face === face)
    // 見落とし探しでは正解を伏せる。
    if (!props.hunt && !side) return []
    return [{ face, label: t(FACE_LABELS[face]), done: !props.hunt && side?.rate === 1000 }]
  })
)
const button =
  'pointer-events-auto relative min-h-11 min-w-11 flex-1 touch-manipulation items-center justify-center rounded-xl border text-xs font-bold shadow-sm focus-visible:ring-2 focus-visible:ring-sim-600 active:scale-95 landscape:w-14 sm:min-h-12'
// スワイプ直後はブラウザがタップの click を省くことがある。指がボタン上で離れたときだけ確定する。
function _tap(event: TouchEvent) {
  const target = event.currentTarget
  const touch = event.changedTouches[0]
  if (!(target instanceof HTMLButtonElement) || !touch || event.touches.length) return
  if (target.contains(document.elementFromPoint(touch.clientX, touch.clientY))) target.click()
}
</script>
<template>
  <div
    v-if="places.length > 1 || viewpoint !== 'front'"
    role="group"
    :aria-label="t('機器の向き')"
    class="z-10 flex shrink-0 gap-1 landscape:absolute landscape:top-1/2 landscape:left-[max(6px,env(safe-area-inset-left))] landscape:grid landscape:-translate-y-1/2 landscape:gap-1.5 landscape:lg:left-4 landscape:[@media(max-height:460px)]:grid-cols-2"
    :class="
      places.length === 1
        ? 'portrait:absolute portrait:bottom-[calc(8rem+env(safe-area-inset-bottom))] portrait:left-2 portrait:w-16'
        : 'portrait:mx-auto portrait:mb-1 portrait:w-full portrait:max-w-sm'
    "
  >
    <button
      v-for="place in places"
      class="flex"
      :key="place.face"
      :data-testid="'look-' + place.face"
      :aria-pressed="viewpoint === place.face"
      :aria-label="
        t(place.done ? '{face}を表示（清拭済み）' : '{face}を表示', { face: place.label })
      "
      :class="[
        button,
        viewpoint === place.face
          ? 'border-sim-800 bg-sim-100 text-sim-950 ring-1 ring-inset ring-sim-800'
          : 'border-slate-300 bg-white/95 text-slate-800 hover:bg-sim-50'
      ]"
      @click="$emit('look', place.face)"
      @touchend.prevent="_tap"
    >
      {{ place.label }}
      <SvgIcon
        v-if="place.done"
        :path="mdiCheckCircle"
        class="absolute -top-1 -right-0.5 rounded-full bg-white text-sim-700"
        :size="15"
      />
    </button>
  </div>
</template>
