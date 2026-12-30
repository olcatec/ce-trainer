<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { mdiCrown, mdiMedal, mdiStarFourPoints } from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { t } from '@/i18n'
import { podium } from '@/sim/cleaning/rankAwards'
import type { Row } from '@/sim/cleaning/useStandings'

const props = defineProps<{ rows: Row[] }>()
const steps = computed(() => podium(props.rows))
const stands = ref<HTMLElement[]>([])
const finishes = [
  {
    medal: 'from-yellow-50 via-amber-200 to-amber-400 text-amber-950 ring-amber-300',
    base: 'h-14 from-amber-100 via-amber-300 to-amber-400 text-amber-950 border-amber-50'
  },
  {
    medal: 'from-white via-slate-200 to-slate-400 text-slate-800 ring-slate-300',
    base: 'h-10 from-slate-100 via-slate-200 to-slate-400 text-slate-900 border-white'
  },
  {
    medal: 'from-orange-50 via-orange-200 to-orange-400 text-orange-950 ring-orange-300',
    base: 'h-8 from-orange-100 via-orange-300 to-orange-400 text-orange-950 border-orange-50'
  }
]
onMounted(() => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  for (const el of stands.value)
    el.animate(
      [
        { opacity: 0, transform: 'translateY(14px)' },
        { opacity: 1, transform: 'translateY(0)' }
      ],
      {
        duration: 360,
        delay: (3 - Number(el.dataset.rank)) * 85,
        fill: 'backwards',
        easing: 'ease-out'
      }
    )
})
</script>
<template>
  <ol
    :aria-label="t('表彰台')"
    data-testid="podium"
    class="flex items-end justify-center gap-1.5 overflow-hidden rounded-2xl bg-linear-to-b from-indigo-50 to-slate-100 px-2 pt-4 text-center"
  >
    <li
      v-for="step in steps"
      :key="step.rank"
      ref="stands"
      :data-rank="step.rank"
      :class="steps.length === 3 && step.rank === 2 && 'order-first'"
      class="min-w-0 max-w-48 flex-1"
    >
      <div aria-hidden="true" class="flex items-center justify-center gap-1.5">
        <SvgIcon
          v-if="step.rank === 1"
          :path="mdiStarFourPoints"
          :size="12"
          class="text-amber-500"
        />
        <span
          :class="[finishes[step.rank - 1]!.medal, step.rank === 1 ? 'size-10' : 'size-8']"
          class="grid shrink-0 place-items-center rounded-full border-2 border-white bg-linear-to-br shadow-sm ring-1"
        >
          <SvgIcon
            :path="step.rank === 1 ? mdiCrown : mdiMedal"
            :size="step.rank === 1 ? 24 : 19"
          />
        </span>
        <SvgIcon
          v-if="step.rank === 1"
          :path="mdiStarFourPoints"
          :size="12"
          class="text-amber-500"
        />
      </div>
      <div class="mt-1.5 space-y-1 text-xs font-bold leading-4">
        <p
          v-for="(winner, i) in step.winners"
          :key="i"
          class="break-all"
          :class="winner.me && 'text-indigo-800'"
        >
          {{ winner.nickname }}
          <span
            v-if="winner.me"
            class="inline-block rounded-full bg-indigo-700 px-1.5 text-[10px] text-white"
            >{{ t('あなた') }}</span
          >
        </p>
      </div>
      <p class="mb-1 text-sm font-bold tabular-nums">{{ t('{n}点', { n: step.points }) }}</p>
      <div
        class="flex items-start justify-center rounded-t-lg border-t-2 bg-linear-to-br pt-0.5 text-base font-black shadow-sm"
        :class="finishes[step.rank - 1]!.base"
      >
        {{ t(step.winners.length > 1 ? '同率{n}位' : '{n}位', { n: step.rank }) }}
      </div>
    </li>
  </ol>
</template>
