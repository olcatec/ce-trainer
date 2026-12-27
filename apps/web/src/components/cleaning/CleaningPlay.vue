<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useImmersive } from '@/components/pacemaker/useImmersive'
import CleaningStatus from '@/components/cleaning/CleaningStatus.vue'
import CleaningControls from '@/components/cleaning/CleaningControls.vue'
import CleaningCountdown from '@/components/cleaning/CleaningCountdown.vue'
import CleaningEvents from '@/components/cleaning/CleaningEvents.vue'
import CleaningTray from '@/components/cleaning/CleaningTray.vue'
import CleaningViewBar from '@/components/cleaning/CleaningViewBar.vue'
import CleaningHome from '@/components/cleaning/CleaningHome.vue'
import CleaningHeader from '@/components/cleaning/CleaningHeader.vue'
import CleaningCollection from '@/components/cleaning/CleaningCollection.vue'
import CleaningOptions from '@/components/cleaning/CleaningOptions.vue'
import CleaningSoil from '@/components/cleaning/CleaningSoil.vue'
import CleaningFeedback from '@/components/cleaning/CleaningFeedback.vue'
import CleaningResult from '@/components/cleaning/CleaningResult.vue'
import CleaningPanel from '@/components/cleaning/CleaningPanel.vue'
import CleaningFaces from '@/components/cleaning/CleaningFaces.vue'
import { t } from '@/i18n'
import { useCleaning } from '@/sim/cleaning/useCleaning'
import type { Rules } from '@/sim/cleaning/soil'
import CleaningRushFeedback from '@/components/cleaning/CleaningRushFeedback.vue'
import { RARE, unitName } from '@/sim/cleaning/devices'
import CleaningGuide from '@/components/cleaning/CleaningGuide.vue'
import type { Tip } from '@/sim/cleaning/tips'

const props = defineProps<{ tips: Tip[]; rules: Rules }>()
const { active: expanded, expand, enter, exit } = useImmersive(() => {}, { landscape: false })
const canvas = ref<HTMLCanvasElement | null>(null)
const {
  phase,
  viewpoint,
  gestureHint,
  faces,
  soil,
  cleared,
  gripLeft,
  topRemaining,
  direction,
  area,
  preview,
  lens,
  vibration,
  canVibrate,
  clearInput,
  device,
  unit,
  count,
  index,
  previous,
  bonus,
  history,
  menu,
  day,
  current,
  queued,
  hunt,
  rush,
  ranking,
  print,
  selected,
  choose,
  manual,
  agent,
  started,
  time,
  rate,
  activeTool,
  panel,
  tip,
  reward,
  trial,
  sound,
  savedError,
  saving,
  normalRecords,
  rushRecords,
  awards,
  additions,
  lastNormal,
  rushBest,
  book,
  account,
  localError,
  toggle,
  review,
  reset,
  finish
} = useCleaning(canvas, props.tips, props.rules)
const { active: racing, running, previous: lastRush, results: report, tenths, points } = rush
const syncing = computed(() => saving.value > 0 || ranking.saving.value > 0 || ranking.busy.value)
const fromResult = computed(() => menu.value === 'collection' && racing.value && !tenths.value)
const units = computed(() => {
  const rows = lastNormal.value
    ? [lastNormal.value]
    : (report.value?.rows.slice(0, report.value.completed) ?? [])
  return Object.fromEntries(rows.map(row => [row.device, row.unit ?? 0]))
})
const rare = computed(() => device.value === RARE)
const target = computed(() => Math.max(rushBest.value, report.value?.best ?? 0))
const dock = computed(() => !!menu.value && !['rush', 'summary'].includes(menu.value))
function confirmDevice() {
  toggle(null)
  void finish(true)
  toggle('summary')
}
function closePanel() {
  if (menu.value === 'rush') void choose()
  else toggle(fromResult.value ? 'rush' : null)
}
const reload = () => window.location.reload()
onMounted(expand)
</script>

<template>
  <section
    data-testid="cleaning-play"
    :data-sim-phase="
      menu === 'rush' || menu === 'summary' || fromResult
        ? 'result'
        : running || started || phase === 'swap'
          ? 'playing'
          : 'intro'
    "
    :aria-busy="syncing"
    :class="expanded ? 'fixed inset-0 z-40' : 'relative h-[calc(100dvh-4rem)] min-h-80'"
    class="isolate overflow-hidden overscroll-contain bg-[radial-gradient(ellipse_at_50%_35%,#faffff,#e4f3f6_55%,#c3dce5)] text-slate-800"
  >
    <div
      class="pointer-events-none absolute inset-0 -z-10 bg-[linear-gradient(#769aaf12_1px,transparent_1px),linear-gradient(90deg,#769aaf12_1px,transparent_1px)] bg-size-[32px_32px]"
    ></div>
    <div
      class="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-1/5 border-t border-white bg-linear-to-b from-white/55 to-sim-50/25"
    ></div>
    <div
      :class="dock && 'xl:-translate-x-[48%] xl:scale-85'"
      class="pointer-events-none absolute inset-x-[28%] bottom-[14%] -z-10 h-[6%] rounded-[50%] bg-slate-600/30 blur-xl"
    ></div>
    <canvas
      ref="canvas"
      :class="dock && 'xl:-translate-x-[21%] xl:scale-85'"
      class="absolute inset-0 block size-full cursor-crosshair touch-none select-none"
      :aria-label="t('汚れた面を指やマウスでなぞって拭く')"
      data-testid="cleaning-canvas"
    ></canvas>
    <div
      :inert="!!menu"
      :class="dock && 'xl:invisible'"
      class="pointer-events-none absolute inset-0 flex flex-col pt-[max(6px,env(safe-area-inset-top))] pr-[max(6px,env(safe-area-inset-right))] pb-[max(3px,env(safe-area-inset-bottom))] pl-[max(6px,env(safe-area-inset-left))] lg:px-4 lg:pt-3 lg:pb-1"
    >
      <div
        class="pointer-events-auto shrink-0 overflow-hidden rounded-2xl bg-ink-950/95 shadow-lg"
        :class="{ 'ring-2 ring-amber-400': rare }"
      >
        <CleaningHeader
          :live="phase === 'live'"
          :racing="racing"
          :running="running"
          @normal="choose()"
          :expanded="expanded"
          @open="toggle"
          @expand="expanded ? exit() : enter()"
        >
          <CleaningHome :running="running" :saving="syncing" @opening="clearInput" />
          <CleaningStatus
            :device="device"
            :unit="unit"
            :index="index"
            :time="racing ? undefined : time"
            :rate="rate"
            :panel="panel"
            :rare="rare"
            :hunt="hunt"
          />
        </CleaningHeader>
        <svg
          class="block h-1 w-full bg-slate-300"
          viewBox="0 0 1000 4"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <rect :width="rate" height="4" class="fill-sim-400" />
        </svg>
      </div>
      <div class="relative flex min-h-0 flex-1 flex-col">
        <div
          class="inset-x-0 z-10 mt-2 flex shrink-0 items-start justify-between gap-2"
          :class="
            racing ? '[@media(max-height:500px)_and_(min-aspect-ratio:3/2)]:absolute' : 'absolute'
          "
        >
          <CleaningCountdown
            v-if="current?.kind === 'rush'"
            :tenths="tenths"
            :waiting="!started && !current.step"
            :points="phase === 'live' ? points : (current?.step ?? 0) * 100"
            :best="target"
          />
          <CleaningFaces
            v-else
            :faces="faces"
            :current="current"
            :queued="queued"
            :started="started"
            :guide="!!(direction || gripLeft || topRemaining || reward)"
          />
          <CleaningControls
            v-if="phase === 'live'"
            :highlight="!!(direction || gripLeft)"
            @reset="reset"
            @review="review"
          />
        </div>
        <div class="relative min-h-0 flex-1">
          <div
            ref="area"
            data-testid="cleaning-area"
            class="absolute inset-0 landscape:inset-x-12"
          ></div>
          <CleaningGuide
            v-if="phase === 'live' && activeTool < 0 && !reward"
            :direction="direction"
            :grip="gripLeft"
            :top="topRemaining"
            :gesture="gestureHint && started && !racing && faces.length > 1"
          />
          <CleaningSoil
            v-if="
              soil &&
              !hunt &&
              !racing &&
              !reward &&
              !gripLeft &&
              !direction &&
              phase === 'live' &&
              !topRemaining
            "
            :soil="soil"
            :cleared="cleared"
            :agent="racing ? -1 : agent"
          />
          <div
            v-if="phase === 'error'"
            class="absolute inset-0 grid place-content-center gap-3 bg-white/95 px-5 text-center text-sm"
            role="alert"
          >
            {{ t('3Dの読み込みに失敗しました。WebGLと通信環境をご確認ください。') }}
            <button
              class="pointer-events-auto rounded-lg bg-sim-700 p-2 text-white"
              @click="reload"
            >
              {{ t('再読み込み') }}
            </button>
          </div>
          <div
            v-if="phase === 'loading'"
            class="absolute inset-0 grid place-content-center gap-4 bg-white/70 text-sm text-sim-800"
            role="status"
          >
            <div
              class="mx-auto size-7 animate-spin rounded-full border-2 border-sim-600 border-t-transparent"
            ></div>
            {{ t('機器を準備しています') }}
          </div>
          <div
            class="pointer-events-none absolute top-1/2 size-24 -translate-y-1/2 overflow-hidden rounded-full border-[3px] border-white bg-sim-50 shadow-lg ring-1 ring-sim-900/40 sm:size-28"
            :class="!lens ? 'hidden' : lens === 'left' ? 'left-2' : 'right-2'"
            data-testid="touch-lens"
            aria-hidden="true"
          >
            <canvas ref="preview" width="192" height="192" class="size-full"></canvas>
            <span
              class="absolute top-1/2 left-1/2 size-3 -translate-1/2 rounded-full border-2 border-white ring-1 ring-sim-950/60"
            ></span>
          </div>
          <CleaningFeedback
            :reward="reward"
            :previous="racing ? undefined : previous"
            :bonus="bonus"
          />
          <CleaningRushFeedback
            v-if="racing && phase === 'live'"
            :key="index"
            :last="lastRush"
            :count="index"
            :fresh="book['rate_' + device] !== 1000 && !rush.completed(device)"
          />
        </div>
      </div>
      <CleaningViewBar
        v-if="!racing && phase === 'live'"
        :faces="faces"
        :viewpoint="viewpoint"
        :hunt="hunt"
        @look="reset"
      />
      <CleaningTray
        :tip="(started || hunt || (racing && running)) && phase === 'live' ? tip : undefined"
        :racing="racing"
        :waiting="racing && !running && !current?.step"
        :hunt="hunt"
        :started="started"
        :normal="!current && !queued"
        :live="phase === 'live'"
        :best="target"
        :active-tool="activeTool"
        :count="count"
        :manual="manual"
        :soil="soil"
        :trial="trial"
        :agent="agent"
        @open="toggle('options')"
        @start="choose('rush')"
        @finish="finish()"
      />
      <p v-if="localError" class="text-center text-xs text-amber-800">
        {{ t('このブラウザに成績を保存できませんでした。') }}
      </p>
      <p v-if="savedError" class="text-center text-xs text-amber-800">
        {{ t('ログイン記録を同期できませんでした。') }}
      </p>
    </div>
    <div
      v-if="dock"
      class="pointer-events-none absolute top-6 left-[29%] hidden -translate-x-1/2 items-center gap-4 rounded-full bg-ink-950 px-5 py-3 text-sm font-bold text-white xl:flex"
    >
      {{ t(unitName(device, unit)) }}
      <span class="text-sim-200">{{ (rate / 10).toFixed(1) }}%</span>
    </div>
    <CleaningPanel
      v-if="menu"
      :menu="menu"
      :key="menu"
      :ranking="ranking.owner.value ? ranking : undefined"
      v-slot="{ ranks }"
      :from-result="fromResult"
      :saving="syncing"
      @close="closePanel"
      @replay="choose('rush')"
    >
      <CleaningEvents
        v-if="menu === 'events'"
        :day="day"
        v-bind="ranks"
        :report="report"
        :best="target"
        :expanded="expanded"
        v-model:sound="sound"
        :faces="faces"
        @expand="expanded ? exit() : enter()"
        :current="current"
        :queued="queued"
        :started="started"
        :print="print"
        :book="book"
        @choose="choose"
        @select="selected = $event"
      />
      <CleaningCollection
        v-else-if="menu === 'collection'"
        :book="book"
        :account="account"
        :failed="localError || savedError"
        :from-result="fromResult"
        :additions="additions"
        :units="units"
        :can-choose="!current && !queued"
        :started="started"
        @start="(id, part) => choose(undefined, id, part)"
      />
      <CleaningResult
        v-else-if="menu === 'summary' || menu === 'rush'"
        :report="menu === 'rush' ? report : undefined"
        :awards="awards"
        :book="book"
        @collection="toggle('collection')"
        :best="target"
        :history="history"
        :count="count"
        :partial="!hunt && started && phase === 'live' ? rate : undefined"
        :account="account"
        :saving="syncing"
        :failed="localError || savedError"
        :normal-records="normalRecords"
        v-bind="ranks"
        :rush-records="rushRecords"
        @confirm="confirmDevice"
      />
      <CleaningOptions
        v-else-if="soil"
        v-model:manual="manual"
        v-model:vibration="vibration"
        :can-vibrate="canVibrate"
        v-model:agent="agent"
        :soil="soil"
        :count="count"
      />
    </CleaningPanel>
  </section>
</template>
