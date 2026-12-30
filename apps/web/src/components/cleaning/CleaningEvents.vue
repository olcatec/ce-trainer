<script setup lang="ts">
import CleaningRankSummary from '@/components/cleaning/CleaningRankSummary.vue'
import type { Period } from '@/sim/cleaning/useStandings'
import CleaningRanking from '@/components/cleaning/CleaningRanking.vue'
import type { Ranking } from '@/sim/cleaning/useRanking'
import CleaningRush from '@/components/cleaning/CleaningRush.vue'
import type { RushReport } from '@/sim/cleaning/rush'
import { computed } from 'vue'
import {
  mdiCartOutline,
  mdiMagnifyScan,
  mdiCheckCircle,
  mdiLockOutline,
  mdiArrowRight
} from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { t } from '@/i18n'
import { FACE_LABELS } from '@/sim/cleaning/faces'
import type { Board } from '@/sim/cleaning/board'
import type { EventKind, Round } from '@/sim/cleaning/events'
import { PRINTS, printFor, ownsPrint, type Collection } from '@/sim/cleaning/collection'

const props = defineProps<{
  ranking?: Ranking
  report?: RushReport
  best: number
  expanded: boolean
  faces: Board['faces']
  day: number
  book: Collection
  current?: Round
  queued?: Round
  started: boolean
  print: number
}>()
const emit = defineEmits<{
  standings: [period: Period]
  choose: [kind?: EventKind]
  select: [n: number]
  expand: []
}>()
const sound = defineModel<boolean>('sound', { required: true })
const kind = computed(() => props.current?.kind ?? props.queued?.kind)
const today = computed(() => props.current?.day ?? props.queued?.day ?? props.day)
const fabric = computed(() => printFor(today.value))
const action =
  'flex w-full items-center justify-center gap-2 rounded-xl p-3 text-sm font-bold disabled:opacity-50'
const swatches = [
  'bg-sim-300',
  'bg-[radial-gradient(circle,#334a72_25%,transparent_27%)] bg-size-[10px_10px] bg-sim-300',
  'bg-[conic-gradient(#334a72_25%,#67e8d6_0_50%,#334a72_0_75%,#67e8d6_0)] bg-size-[14px_14px]',
  'bg-[repeating-radial-gradient(ellipse_at_top,#67e8d6_0px_4px,#334a72_5px_8px)]'
]
</script>

<template>
  <div class="space-y-3 text-sm text-slate-700">
    <div class="flex gap-2 text-xs font-bold">
      <button class="rounded-lg bg-slate-100 p-3" @click="sound = !sound">
        {{ t(sound ? '音を消す' : '音を出す') }}
      </button>
      <button class="rounded-lg bg-slate-100 p-3 md:hidden" @click="emit('expand')">
        {{ t(expanded ? '全画面を終える' : '全画面で表示') }}
      </button>
    </div>
    <dl
      v-if="!current || current.kind === 'cart'"
      class="grid grid-flow-col auto-cols-fr gap-1 text-center text-xs"
      :aria-label="t('面ごとの拭き取り率')"
    >
      <div v-for="side in faces" :key="side.face" class="rounded-lg bg-sim-50 py-2">
        <dt>{{ t(FACE_LABELS[side.face]) }}</dt>
        <dd class="font-bold text-sim-800">{{ (side.rate / 10).toFixed(1) }}%</dd>
      </div>
    </dl>
    <CleaningRush
      v-if="!kind || kind === 'rush'"
      :report="report"
      :best="best"
      :active="!!current"
      :queued="!!queued"
      :started="started"
      @start="emit('choose', 'rush')"
    />
    <CleaningRankSummary v-if="ranking" :ranking="ranking" @open="emit('standings', $event)" />
    <CleaningRanking v-if="ranking" :ranking="ranking" />
    <section v-if="!kind || kind === 'cart'" class="rounded-2xl bg-sim-50 p-4">
      <div class="flex items-center gap-2 text-sim-950">
        <SvgIcon :path="mdiCartOutline" :size="22" />
        <h3 class="font-bold">{{ t('今日の返却カート') }}</h3>
        <span class="ml-auto rounded-full bg-white px-2 py-1 text-xs font-bold text-sim-800">{{
          book.cartDay === today ? t('達成済み') : t('日替わり')
        }}</span>
      </div>
      <p class="mt-2 text-xs leading-5">
        {{ t('3台とも95%以上で重点箇所を拭ききると、クロスの柄を獲得。3台で通常の列に戻ります。') }}
      </p>
      <div class="my-3 flex items-center gap-2 text-xs font-bold text-sim-950">
        <span
          :class="swatches[fabric]"
          class="h-6 w-9 -rotate-6 rounded border-2 border-white shadow-sm"
        ></span>
        {{ t('今日の柄は「{name}」', { name: t(PRINTS[fabric]!) }) }}
        <span v-if="current" class="ml-auto">{{
          t('仕上げ {n} / 3台', { n: current.finished })
        }}</span>
      </div>
      <button
        v-if="!current && !queued"
        :class="action"
        class="bg-sim-700 text-white hover:bg-sim-800"
        data-testid="start-cart"
        @click="emit('choose', 'cart')"
      >
        {{ started ? t('この台のあとにカートを開始') : t('カートを開始')
        }}<SvgIcon :path="mdiArrowRight" :size="17" />
      </button>
    </section>
    <section v-if="!kind || kind === 'hunt'" class="rounded-2xl bg-indigo-50 p-4">
      <h3 class="flex items-center gap-2 font-bold text-indigo-950">
        <SvgIcon :path="mdiMagnifyScan" :size="22" />{{ t('見落とし探し') }}
      </h3>
      <p class="my-2 text-xs leading-5">
        {{
          t(
            '機器を回して、残った汚れを1か所だけ探そう。台数、コンボ、タイムの記録には影響しません。'
          )
        }}
      </p>
      <button
        v-if="!current && !queued"
        :class="action"
        class="bg-white text-indigo-800 ring-1 ring-inset ring-indigo-200 hover:bg-indigo-100"
        data-testid="start-hunt"
        @click="emit('choose', 'hunt')"
      >
        {{ started ? t('この台のあとに見落とし探し') : t('見落とし探しを開始')
        }}<SvgIcon :path="mdiArrowRight" :size="17" />
      </button>
    </section>
    <button
      v-if="queued || (current && (!started || current.kind !== 'cart'))"
      :class="action"
      class="border border-slate-300 hover:bg-slate-50"
      @click="emit('choose')"
    >
      {{
        queued
          ? t('イベントの予約を取り消す')
          : current?.kind === 'rush'
            ? t('じっくりモードへ')
            : t('じっくりモードに戻る')
      }}
    </button>
    <h3 class="pt-1 font-bold">{{ t('クロスの柄') }}</h3>
    <div class="grid grid-cols-4 gap-2">
      <button
        v-for="(name, i) in PRINTS"
        :key="name"
        :data-testid="'print-' + i"
        :disabled="!ownsPrint(book, i)"
        :aria-pressed="print === i"
        @click="emit('select', i)"
        class="relative flex flex-col items-center gap-1.5 rounded-xl border p-2 text-[11px] font-bold disabled:opacity-50 sm:text-xs"
        :class="print === i ? 'border-sim-600 bg-sim-50 text-sim-900' : 'border-slate-200'"
      >
        <span :class="swatches[i]" class="h-7 w-10 rounded-md"></span>
        <SvgIcon
          v-if="print === i || !ownsPrint(book, i)"
          :path="print === i ? mdiCheckCircle : mdiLockOutline"
          :size="16"
          class="absolute top-1 right-1 rounded-full bg-white"
        />
        {{ t(name) }}
      </button>
    </div>
  </div>
</template>
