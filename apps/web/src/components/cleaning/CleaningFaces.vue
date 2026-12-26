<script setup lang="ts">
import { computed } from 'vue'
import { t } from '@/i18n'
import { FACE_LABELS } from '@/sim/cleaning/faces'
import type { Board } from '@/sim/cleaning/board'
import type { Round } from '@/sim/cleaning/events'
const props = defineProps<{
  faces: Board['faces']
  current?: Round
  queued?: Round
  started: boolean
  guide: boolean
}>()
const active = computed(() => props.faces.find(side => side.active))
const next = computed(() => props.faces.find(side => side.rate < 980 && !side.active))
const target = computed(() => {
  const other = props.faces[1]
  if (!other) return t('正面のみ')
  if (props.faces.length === 2) return t('正面と{face}', { face: t(FACE_LABELS[other.face]) })
  return t('全5面')
})
</script>
<template>
  <div
    class="pointer-events-none flex min-w-0 flex-1 flex-wrap items-start justify-end gap-1 text-xs font-bold sm:gap-2 sm:text-sm"
    :class="current?.kind !== 'hunt' && 'pl-24'"
  >
    <span v-if="current?.kind === 'hunt'" class="rounded-full bg-white/90 px-3 py-2">{{
      t('回して残り1か所を探そう')
    }}</span>
    <template v-else>
      <dl class="sr-only" :aria-label="t('面ごとの拭き取り率')">
        <div
          v-for="side in faces"
          :key="side.face"
          :data-testid="'face-' + side.face"
          :data-rate="side.rate"
        >
          <dt>{{ t(FACE_LABELS[side.face]) }}</dt>
          <dd>{{ Math.floor(side.rate / 10) }}%</dd>
        </div>
      </dl>
      <span v-if="queued || current" class="rounded-full bg-amber-100 px-2 py-1 text-amber-950">{{
        queued ? t('予約中') : t('カート {n}/3', { n: (current?.step ?? 0) + 1 })
      }}</span>
      <span
        v-if="active && !guide && !queued && (!current || started)"
        data-testid="wipe-target"
        class="rounded-full bg-white/95 px-3 py-1 text-sim-900 shadow-sm"
      >
        {{
          !started || faces.length === 1
            ? target
            : active.rate >= 980 && next
              ? t('次は{face}を拭こう', { face: t(FACE_LABELS[next.face]) })
              : t(FACE_LABELS[active.face]) + ' ' + Math.floor(active.rate / 10) + '%'
        }}
      </span>
    </template>
  </div>
</template>
