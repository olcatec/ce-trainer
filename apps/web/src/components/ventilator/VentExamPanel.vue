<script setup lang="ts">
/**
 * 検査の区画(HTML。この区画で WebGL は動かさない。docs/specs/ventilator-screen.md「検査」)。
 * 「血液ガスを採る」(2 分)「レントゲンを撮る」(5 分)のボタンと結果待ちの表示(シミュレーションの時計の残り)。
 * 血液ガス: 最新の結果の表(正常範囲を外れた値に「高」「低」)・2 件以上でトレンドのグラフと全件の表。
 * レントゲン: 最新の写真を初めから出し、記録を選んで前の写真も見られる(「前の写真と並べる」で 1 つ前と並べる)。
 * 画像は親(useChestXrays)が記録ごとに 1 回だけ描いたもの。プレイ中に今の肺の状態(chest_view)は読まない。
 * 時刻は症例の開始を 0 分とする(前の結果は「−20 分」、プレイ中は「+3 分」)
 */
import { computed, ref, watch } from 'vue'
import { useT, type MessageKey } from '@/i18n'
import {
  formatRemaining,
  gasItems,
  rangeText,
  sortByTime,
  type GasItemId
} from '@/sim/ventilator/exam'
import type { View } from '@/sim/ventilator/types'
import { formatSettings, formatSource, formatTime } from './examFormat'
import VentGasTrend from './VentGasTrend.vue'
import VentXrayCredit from './VentXrayCredit.vue'

const props = withDefaults(
  defineProps<{
    view: View | null
    skipping: boolean
    /** レントゲンの記録の番号 → 画像(描けたものだけ) */
    xrayImages?: Record<number, string>
    /** 画像を作れなかった(この端末で X 線の描画ができない) */
    xrayFailed?: boolean
  }>(),
  { xrayImages: () => ({}), xrayFailed: false }
)
const emit = defineEmits<{ drawAbg: []; xray: [] }>()

type ExamTab = 'gas' | 'xray'

const t = useT()
const tab = ref<ExamTab>('gas')

const gases = computed(() => sortByTime(props.view?.blood_gases ?? []))
const xrays = computed(() => sortByTime(props.view?.chest_xrays ?? []))
const latest = computed(() => gases.value.at(-1) ?? null)
const latestItems = computed(() => (latest.value ? gasItems(latest.value) : []))
/** テスト肺(基礎の課題の一部)は患者がいないので検査ができない */
const noPatient = computed(() => props.view !== null && props.view.patient === null)

const abgLeft = computed(() => _left(props.view?.abg_done_tick ?? null))
const xrayLeft = computed(() => _left(props.view?.xray_done_tick ?? null))

function _left(doneTick: number | null): string | null {
  const view = props.view
  if (!view || doneTick === null) return null
  return formatRemaining(doneTick - view.tick)
}

/** 選んだ写真(時刻の順の番号)。null なら最新 */
const picked = ref<number | null>(null)
/** 1 つ前の写真と並べる */
const compare = ref(false)

/** 結果が出たばかりの記録(時刻の順の番号)。次の結果が出るまで目立たせる */
const freshGas = ref<number | null>(null)
const freshXray = ref<number | null>(null)
const announce = ref('')

/** 記録の数が増えたら onArrive(最初に見た数は基準にするだけ) */
function _watchArrival(count: () => number | null, onArrive: (index: number) => void): void {
  let seen: number | null = null
  watch(count, next => {
    if (next === null) return
    if (seen !== null && next > seen) onArrive(next - 1)
    seen = next
  })
}
_watchArrival(
  () => (props.view ? props.view.blood_gases.length : null),
  index => {
    freshGas.value = index
    tab.value = 'gas'
    announce.value = t('血液ガスの結果が出ました')
  }
)
_watchArrival(
  () => (props.view ? props.view.chest_xrays.length : null),
  index => {
    freshXray.value = index
    picked.value = null
    tab.value = 'xray'
    announce.value = t('レントゲンの結果が出ました')
  }
)

const shownIndex = computed(() => {
  const count = xrays.value.length
  if (count === 0) return null
  return picked.value !== null && picked.value < count ? picked.value : count - 1
})
/** 並べて出す写真(時刻の順の番号。前 → 選んだもの) */
const shown = computed(() => {
  const index = shownIndex.value
  if (index === null) return []
  return compare.value && index > 0 ? [index - 1, index] : [index]
})
function imageOf(index: number): string | null {
  const record = xrays.value[index]
  return record ? (props.xrayImages[record.index] ?? null) : null
}

const TABS: { id: ExamTab; label: MessageKey }[] = [
  { id: 'gas', label: '血液ガス' },
  { id: 'xray', label: 'レントゲン' }
]

function range(id: GasItemId): string {
  const { min, max } = rangeText(id)
  if (min !== undefined && max !== undefined) return `${min}–${max}`
  if (min !== undefined) return t('{min} 以上', { min })
  if (max !== undefined) return t('{max} 以下', { max })
  return ''
}

const FLAG_CLASS = {
  high: 'bg-rose-50 text-rose-700 ring-rose-200',
  low: 'bg-sky-50 text-sky-800 ring-sky-200'
} as const
</script>

<template>
  <section
    class="rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-900"
    data-testid="vent-exam"
    :aria-label="t('検査')"
  >
    <div class="flex flex-wrap items-center gap-2">
      <button
        type="button"
        class="rounded-lg bg-teal-700 px-3 py-1.5 font-bold text-white hover:bg-teal-800 disabled:bg-slate-300"
        :disabled="!view || noPatient || abgLeft !== null || skipping"
        data-testid="vent-draw-abg"
        @click="emit('drawAbg')"
      >
        {{ t('血液ガスを採る') }}
        <span class="font-normal opacity-80">{{ t('(2 分)') }}</span>
      </button>
      <button
        type="button"
        class="rounded-lg bg-teal-700 px-3 py-1.5 font-bold text-white hover:bg-teal-800 disabled:bg-slate-300"
        :disabled="!view || noPatient || xrayLeft !== null || skipping"
        data-testid="vent-xray"
        @click="emit('xray')"
      >
        {{ t('レントゲンを撮る') }}
        <span class="font-normal opacity-80">{{ t('(5 分)') }}</span>
      </button>
    </div>
    <p v-if="noPatient" class="mt-2 text-slate-500">{{ t('テスト肺では検査はできません。') }}</p>
    <ul v-if="abgLeft !== null || xrayLeft !== null" class="mt-2 space-y-1">
      <li
        v-if="abgLeft !== null"
        class="font-num rounded-md bg-amber-50 px-2 py-1 text-amber-900 ring-1 ring-amber-200"
        data-testid="vent-abg-waiting"
      >
        {{ t('血液ガス: 結果まで {time}(シミュレーションの時計)', { time: abgLeft }) }}
      </li>
      <li
        v-if="xrayLeft !== null"
        class="font-num rounded-md bg-amber-50 px-2 py-1 text-amber-900 ring-1 ring-amber-200"
        data-testid="vent-xray-waiting"
      >
        {{ t('レントゲン: 結果まで {time}(シミュレーションの時計)', { time: xrayLeft }) }}
      </li>
    </ul>
    <p class="sr-only" aria-live="polite">{{ announce }}</p>

    <div class="mt-3 flex gap-1 border-b border-slate-200" role="tablist">
      <button
        v-for="item in TABS"
        :key="item.id"
        type="button"
        role="tab"
        :aria-selected="tab === item.id"
        class="-mb-px rounded-t-md border px-3 py-1.5 font-bold"
        :class="
          tab === item.id
            ? 'border-slate-200 border-b-white bg-white text-teal-800'
            : 'border-transparent text-slate-500 hover:text-slate-800'
        "
        :data-testid="`vent-exam-tab-${item.id}`"
        @click="tab = item.id"
      >
        {{ t(item.label) }}
        <span class="font-num font-normal">{{
          item.id === 'gas' ? gases.length : xrays.length
        }}</span>
      </button>
    </div>

    <!-- 血液ガス -->
    <div v-if="tab === 'gas'" class="pt-2" data-testid="vent-exam-gas">
      <p v-if="!latest" class="text-slate-500">{{ t('まだ記録がありません。') }}</p>
      <template v-else>
        <div
          class="rounded-md p-2"
          :class="
            freshGas === gases.length - 1 ? 'bg-amber-50 ring-2 ring-amber-400' : 'bg-slate-50'
          "
          data-testid="vent-abg-latest"
        >
          <h3 class="flex flex-wrap items-baseline gap-x-2 font-bold">
            {{ t('最新の血液ガス') }}
            <span class="font-num">{{ formatTime(t, latest) }}</span>
            <span class="text-xs font-normal text-slate-500">{{
              formatSource(t, latest.source)
            }}</span>
            <span
              v-if="freshGas === gases.length - 1"
              class="rounded bg-amber-500 px-1.5 text-xs text-white"
              data-testid="vent-abg-fresh"
            >
              {{ t('新しい結果') }}
            </span>
          </h3>
          <p class="mt-0.5 text-xs text-slate-600">{{ formatSettings(t, latest) }}</p>
          <table class="mt-1 w-full text-left">
            <thead class="text-xs text-slate-500">
              <tr>
                <th class="py-0.5 pr-2 font-normal">{{ t('項目') }}</th>
                <th class="py-0.5 pr-2 text-right font-normal">{{ t('値') }}</th>
                <th class="py-0.5 pr-2 font-normal">{{ t('正常範囲') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="item in latestItems"
                :key="item.id"
                class="border-t border-slate-200"
                :data-testid="`vent-abg-${item.id}`"
              >
                <th class="py-1 pr-2 font-normal text-slate-600">
                  {{ item.name }}
                  <span v-if="item.unit" class="text-xs text-slate-400">{{ item.unit }}</span>
                </th>
                <td class="font-num py-1 pr-2 text-right">
                  <span :class="item.flag ? 'font-bold' : ''">{{ item.text }}</span>
                  <span
                    v-if="item.flag"
                    class="ml-1 rounded px-1 text-xs font-bold ring-1"
                    :class="FLAG_CLASS[item.flag]"
                  >
                    {{ item.flag === 'high' ? t('高') : t('低') }}
                  </span>
                </td>
                <td class="font-num py-1 pr-2 text-xs text-slate-500">{{ range(item.id) }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <template v-if="gases.length >= 2">
          <VentGasTrend :records="gases" :fresh="freshGas" />

          <h3 class="mt-3 font-bold">{{ t('血液ガスの全件(時刻の順)') }}</h3>
          <div class="mt-1 w-0 min-w-full overflow-x-auto">
            <table
              class="font-num w-full min-w-[34rem] text-left text-xs"
              data-testid="vent-abg-all"
            >
              <thead class="text-slate-500">
                <tr>
                  <th class="py-1 pr-2 font-normal">{{ t('時刻') }}</th>
                  <th
                    v-for="item in latestItems"
                    :key="item.id"
                    class="py-1 pr-2 text-right font-normal"
                  >
                    {{ item.name }}
                  </th>
                  <th class="py-1 pr-2 font-normal">{{ t('その時の設定') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="(record, index) in gases"
                  :key="index"
                  class="border-t border-slate-100 align-top"
                  :class="index === freshGas ? 'bg-amber-50 font-bold' : ''"
                >
                  <td class="py-1 pr-2 whitespace-nowrap">
                    {{ formatTime(t, record) }}
                    <span class="block font-normal text-slate-400">{{
                      formatSource(t, record.source)
                    }}</span>
                  </td>
                  <td
                    v-for="item in gasItems(record)"
                    :key="item.id"
                    class="py-1 pr-2 text-right whitespace-nowrap"
                    :class="item.flag ? 'text-rose-800' : ''"
                  >
                    {{ item.text
                    }}<span v-if="item.flag" class="ml-0.5 font-bold">{{
                      item.flag === 'high' ? t('高') : t('低')
                    }}</span>
                  </td>
                  <td class="py-1 pr-2 font-normal text-slate-600">
                    {{ formatSettings(t, record) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
        <p class="mt-2 text-xs text-slate-500">
          {{ t('時刻は症例の開始を 0 分とします。圧の単位は cmH2O です。') }}
        </p>
      </template>
    </div>

    <!-- レントゲン(記録ごとに 1 回だけ描いた画像) -->
    <div v-else class="pt-2" data-testid="vent-exam-xray">
      <p v-if="xrays.length === 0" class="text-slate-500">{{ t('まだ記録がありません。') }}</p>
      <template v-else>
        <div class="grid gap-2" :class="shown.length > 1 ? 'grid-cols-2' : 'grid-cols-1'">
          <figure
            v-for="index in shown"
            :key="xrays[index]!.index"
            :data-testid="index === shownIndex ? 'vent-xray-shown' : 'vent-xray-previous'"
          >
            <img
              v-if="imageOf(index)"
              :src="imageOf(index)!"
              :alt="t('胸部のレントゲン(正面・臥位){time}', { time: formatTime(t, xrays[index]!) })"
              class="aspect-square w-full rounded-md bg-black"
              :class="index === freshXray ? 'ring-2 ring-amber-400' : ''"
              data-testid="vent-xray-image"
            />
            <div
              v-else
              class="grid aspect-square w-full place-items-center rounded-md bg-slate-800 p-4 text-center text-xs text-slate-200"
              data-testid="vent-xray-pending"
            >
              {{
                xrayFailed ? t('この端末では画像を作れませんでした。') : t('画像を作っています…')
              }}
            </div>
            <figcaption class="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-xs">
              <span class="font-num font-bold">{{ formatTime(t, xrays[index]!) }}</span>
              <span class="text-slate-500">{{ formatSource(t, xrays[index]!.source) }}</span>
              <span class="text-slate-500">{{ t('正面・臥位') }}</span>
              <span
                v-if="index === freshXray"
                class="rounded bg-amber-500 px-1.5 text-white"
                data-testid="vent-xray-fresh"
              >
                {{ t('新しい結果') }}
              </span>
            </figcaption>
          </figure>
        </div>
        <label
          v-if="xrays.length > 1"
          class="mt-2 inline-flex items-center gap-2 text-sm"
          :class="shownIndex === 0 ? 'text-slate-400' : ''"
        >
          <input
            v-model="compare"
            type="checkbox"
            class="h-4 w-4 accent-teal-700"
            :disabled="shownIndex === 0"
            data-testid="vent-xray-compare"
          />
          {{ t('前の写真と並べる') }}
        </label>
        <div
          class="mt-2 flex flex-wrap gap-1"
          role="group"
          :aria-label="t('見る写真')"
          data-testid="vent-xray-list"
        >
          <button
            v-for="(record, index) in xrays"
            :key="record.index"
            type="button"
            class="font-num min-h-11 rounded-md border px-2 py-1 text-left text-xs leading-tight"
            :class="[
              index === shownIndex
                ? 'border-teal-700 bg-teal-50 font-bold text-teal-900'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
              index === freshXray ? 'ring-2 ring-amber-400' : ''
            ]"
            :aria-pressed="index === shownIndex"
            :data-testid="`vent-xray-pick-${index}`"
            @click="picked = index"
          >
            {{ formatTime(t, record) }}
            <span class="block font-normal text-slate-500">{{
              formatSource(t, record.source)
            }}</span>
          </button>
        </div>
        <VentXrayCredit class="mt-2" />
      </template>
    </div>
  </section>
</template>
