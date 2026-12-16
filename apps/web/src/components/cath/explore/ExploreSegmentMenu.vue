<script setup lang="ts">
/**
 * 「冠動脈を作って学ぶ」の「病変を置く」メニュー(2026-12-16 オーナー決定: 3D を押して置くのはやめ、区域の番号から選ぶ)。
 * 冠動脈ごとに AHA の区域の番号を並べ、押すとその区域の真ん中に病変を置く(種類・位置はパネルで変える)。
 * いまの走行に無い区域(左優位の #4PD など)は押せない。病変のある区域には点を付ける
 */
import { useT } from '@/i18n'
import type { LesionSpec } from '@/sim/cath/lesionSpec'
import { SEGMENT_GROUPS } from '@/sim/cath/quiz/findings'
import { MAX_LESIONS } from '@/sim/cath/explore/state'

const props = defineProps<{
  /** いまの走行にある区域(読み込むまでは null。そのときは全部押せる) */
  present: ReadonlySet<string> | null
  lesions: readonly LesionSpec[]
}>()
const emit = defineEmits<{ place: [segment: string] }>()
const t = useT()

const has = (segment: string) => props.lesions.some(lesion => lesion.segment === segment)
const absent = (segment: string) => !!props.present && !props.present.has(segment)
</script>

<template>
  <div class="space-y-2" data-testid="cath-explore-segment-menu">
    <p class="text-xs font-bold text-white/90">
      {{ t('病変を置く区域') }}
    </p>
    <p v-if="lesions.length >= MAX_LESIONS" class="text-xs text-amber-300">
      {{ t('病変は {count} つまでです。', { count: MAX_LESIONS }) }}
    </p>
    <div v-for="group in SEGMENT_GROUPS" :key="group.vessel" class="space-y-1">
      <p class="text-[11px] text-white/60">{{ t(group.label) }}</p>
      <div class="flex flex-wrap gap-1">
        <button
          v-for="segment in group.segments"
          :key="segment"
          type="button"
          class="font-num relative min-w-11 rounded-md bg-white/10 px-2 py-2 text-sm font-bold text-white transition hover:bg-white/20 disabled:opacity-30"
          :disabled="absent(segment) || lesions.length >= MAX_LESIONS"
          :title="absent(segment) ? t('この走行には無い区域') : undefined"
          :data-testid="`cath-explore-place-${segment}`"
          @click="emit('place', segment)"
        >
          #{{ segment }}
          <span
            v-if="has(segment)"
            class="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-yellow-300"
          />
        </button>
      </div>
    </div>
  </div>
</template>
