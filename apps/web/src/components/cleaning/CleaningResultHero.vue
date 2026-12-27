<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { mdiTrophy, mdiStarFourPoints } from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { t } from '@/i18n'

const props = defineProps<{
  title: string
  points: number
  rush?: boolean
  percent?: boolean
  stats: { label: string; value: string }[]
}>()
const shown = ref(props.points)
const medal = ref<HTMLElement>()
const sparks = ref<HTMLElement[]>([])
let frame = 0
const colors = ['bg-amber-300', 'bg-sim-200', 'bg-white', 'bg-orange-300']

onMounted(() => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  medal.value?.animate(
    [
      { transform: 'scale(0.35) rotate(-18deg)', opacity: 0 },
      { transform: 'scale(1.16) rotate(6deg)', offset: 0.65 },
      { transform: 'scale(1)' }
    ],
    { duration: 550, easing: 'ease-out' }
  )
  sparks.value.forEach((spark, i) => {
    const x = (i % 2 ? 1 : -1) * (44 + ((i * 37) % 192))
    const y = (i * 23) % 82
    spark.animate(
      [
        { transform: 'translate(0,0)', opacity: 0 },
        { opacity: 1, offset: 0.08 },
        { transform: `translate(${x * 0.7}px,-${y}px) rotate(140deg)`, offset: 0.35 },
        { transform: `translate(${x}px,185px) rotate(460deg)`, opacity: 0 }
      ],
      { delay: 160 + (i % 6) * 38, duration: 1100 + (i % 7) * 75, easing: 'ease-out' }
    )
  })
  let start: number | undefined
  function count(now: number) {
    start ??= now
    const progress = Math.min(1, (now - start) / 850)
    shown.value = Math.round(props.points * (1 - (1 - progress) ** 3))
    if (progress < 1) frame = requestAnimationFrame(count)
  }
  frame = requestAnimationFrame(count)
})
onUnmounted(() => cancelAnimationFrame(frame))
</script>
<template>
  <section
    data-testid="result-hero"
    class="relative isolate overflow-hidden rounded-2xl bg-linear-to-br from-ink-950 p-4 text-center text-white sm:p-5"
    :class="rush ? 'via-indigo-950 to-indigo-800' : 'via-sim-950 to-sim-700'"
  >
    <div
      aria-hidden="true"
      class="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_50%_15%,#fcd34d33,transparent_55%)]"
    ></div>
    <div
      aria-hidden="true"
      class="relative mx-auto mb-2 flex w-fit items-center gap-4 text-amber-200"
    >
      <SvgIcon :path="mdiStarFourPoints" :size="16" />
      <span
        ref="medal"
        class="grid size-14 place-items-center rounded-full border-2 border-amber-50 bg-linear-to-br from-yellow-100 via-amber-300 to-orange-400 text-amber-950 ring-4 ring-amber-100/20"
      >
        <SvgIcon :path="mdiTrophy" :size="32" />
      </span>
      <SvgIcon :path="mdiStarFourPoints" :size="16" />
      <i
        v-for="n in 36"
        :key="n"
        ref="sparks"
        class="pointer-events-none absolute top-1/2 left-1/2 h-2 w-1 rounded-sm opacity-0"
        :class="colors[n % 4]"
      ></i>
    </div>
    <h3 class="text-sm font-bold tracking-wide text-amber-200">{{ title }}</h3>
    <p class="mt-1 text-5xl font-black tabular-nums" aria-hidden="true">
      <span v-if="percent" class="mr-2 text-xs">{{ t('平均拭き取り率') }}</span>{{
        percent ? (shown / 10).toFixed(1) : shown
      }}<span class="ml-1 text-lg">{{ percent ? '%' : rush ? t('点') : 'pt' }}</span>
    </p>
    <span class="sr-only">{{
      percent
        ? t('平均拭き取り率') + (points / 10).toFixed(1) + '%'
        : rush
          ? t('{n}点', { n: points })
          : points + ' pt'
    }}</span>
    <dl
      class="mt-4 grid grid-flow-col auto-cols-fr divide-x divide-white/20 rounded-xl bg-black/20 py-2.5"
    >
      <div v-for="stat in stats" :key="stat.label">
        <dt class="text-[11px] text-slate-200 sm:text-xs">{{ stat.label }}</dt>
        <dd class="mt-0.5 text-sm font-bold tabular-nums sm:text-base">{{ stat.value }}</dd>
      </div>
    </dl>
    <slot />
  </section>
</template>
