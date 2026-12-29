<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { mdiLockOutline, mdiCheckDecagram, mdiStarFourPoints, mdiMagnify, mdiHelp } from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import CleaningCategories from '@/components/cleaning/CleaningCategories.vue'
import CleaningEntry from '@/components/cleaning/CleaningEntry.vue'
import CleaningGear from '@/components/cleaning/CleaningGear.vue'
import { categoryOf, progressOf, type Category } from '@/sim/cleaning/categories'
import { t } from '@/i18n'
import { cleaningAssets } from '@/sim/cleaning/assets'
import { DEVICES, NAMES, RARE, type Device } from '@/sim/cleaning/devices'
import { entry, shelf, type Collection } from '@/sim/cleaning/collection'
const props = defineProps<{
  book: Collection
  account: boolean
  failed: boolean
  additions: Device[]
  fromResult: boolean
  units: Partial<Record<Device, number>>
  canChoose: boolean
  started: boolean
}>()
defineEmits<{ start: [id: Device, unit: number] }>()
const root = ref<HTMLElement>()
const query = ref('')
const tab = ref(0)
const group = ref<Category>()
const filter = ref<'all' | 'owned' | 'missing' | 'recent'>(props.fromResult ? 'recent' : 'all')
const active = ref<Device | undefined>(props.fromResult ? props.additions[0] : undefined)
let scroll = 0
const selectedGroup = computed(() => group.value && progressOf(props.book, group.value))
const registered = computed(() => shelf(props.book).length)
const items = computed(() => {
  const needle = query.value.trim().normalize('NFKC').toLowerCase()
  const ids = filter.value === 'recent' ? props.additions : DEVICES
  return ids.filter(id => {
    const { collected } = entry(props.book, id)
    return (
      (!group.value || categoryOf(id) === group.value) &&
      (filter.value !== 'missing' || !collected) &&
      (filter.value !== 'owned' || collected) &&
      (t(NAMES[id]) + ' ' + id).normalize('NFKC').toLowerCase().includes(needle)
    )
  })
})
function poster(id: Device) {
  return cleaningAssets['./models/' + (id === 'patient-monitor' ? 'preview' : id) + '.webp']
}
function selectGroup(name?: Category) {
  group.value = name
  query.value = ''
  filter.value = selectedGroup.value?.missing.length ? 'missing' : 'all'
  tab.value = 0
  root.value?.parentElement?.scrollTo(0, 0)
}
async function open(id?: Device) {
  const panel = root.value?.parentElement
  if (!active.value) scroll = panel?.scrollTop ?? 0
  const paging = active.value && id
  const previous = active.value
  active.value = id
  await nextTick()
  panel?.scrollTo(0, id ? 0 : scroll)
  if (paging) return
  const target = id ? 'shelf-back' : 'card-' + previous
  const button = root.value?.querySelector<HTMLButtonElement>('[data-testid="' + target + '"]')
  button?.focus({ preventScroll: true })
  if (!id) button?.scrollIntoView({ block: 'nearest' })
}
watch([filter, query], () => root.value?.parentElement?.scrollTo(0, 0))
</script>
<template>
  <div ref="root">
    <CleaningEntry
      v-if="active"
      :active="active"
      :initial-unit="units[active] ?? 0"
      :items="items"
      :book="book"
      :can-choose="canChoose"
      :started="started"
      @back="open()"
      @open="open"
      @start="(id, n) => $emit('start', id, n)"
    />
    <template v-else>
      <div
        class="flex items-center gap-3 rounded-2xl [@media(max-height:620px)]:py-1 bg-linear-to-r from-ink-950 to-sim-900 px-4 py-3 text-white"
      >
        <SvgIcon :path="mdiCheckDecagram" :size="24" class="shrink-0 text-sim-200" />
        <div class="min-w-0 flex-1">
          <div
            class="flex items-baseline justify-between gap-1 text-sm font-bold"
            data-testid="collected"
          >
            <span>{{ t('登録済み') }}</span><span class="tabular-nums"
              ><strong class="text-xl text-sim-200">{{ registered }}</strong> /
              {{ DEVICES.length }}</span
            >
          </div>
          <svg
            viewBox="0 0 100 4"
            preserveAspectRatio="none"
            aria-hidden="true"
            class="mt-1 block h-1.5 w-full overflow-hidden rounded-full bg-white/20"
          >
            <rect :width="(registered * 100) / DEVICES.length" height="4" class="fill-sim-300" />
          </svg>
        </div>
      </div>
      <nav
        class="my-3 [@media(max-height:620px)]:my-1 flex gap-1 rounded-xl bg-slate-100 p-1 text-xs font-bold sm:text-sm"
      >
        <button
          v-for="(label, i) in ['機器一覧', 'カテゴリー', '道具と称号'] as const"
          :key="label"
          class="grow rounded-lg min-h-11 px-1"
          :class="tab === i ? 'bg-white text-sim-800 shadow-sm' : 'text-slate-600'"
          :aria-pressed="tab === i"
          @click="tab = i"
        >
          {{ t(label) }}
        </button>
      </nav>
      <CleaningCategories v-if="tab === 1" :book="book" @select="selectGroup" />

      <CleaningGear
        v-else-if="tab === 2"
        :count="book.finished ?? 0"
        :longest="book.longest ?? 0"
      />
      <template v-else>
        <div
          v-if="selectedGroup"
          class="mb-2 flex flex-wrap items-center gap-1 rounded-lg bg-sim-50 px-2 text-xs text-sim-950"
        >
          <b
            >{{ t(selectedGroup.name) }} · {{ selectedGroup.collected }} /
            {{ selectedGroup.total }}</b
          >
          <button class="ml-auto min-h-10 underline" @click="selectGroup()">
            {{ t('カテゴリーを解除') }}
          </button>
        </div>
        <div
          class="bg-white pb-2 pt-1 [@media(min-height:540px)]:sticky [@media(min-height:540px)]:top-0 [@media(min-height:540px)]:z-10"
        >
          <label class="relative block">
            <SvgIcon :path="mdiMagnify" :size="21" class="absolute top-3 left-3 text-slate-500" />
            <input
              v-model="query"
              type="search"
              :aria-label="t('機器名で検索')"
              :placeholder="t('機器名で検索')"
              class="h-11 w-full rounded-xl border border-slate-300 bg-white pr-3 pl-10 text-base"
            />
          </label>
          <div class="mt-2 flex flex-wrap items-center gap-1 text-xs font-bold">
            <template v-for="key in ['all', 'owned', 'missing', 'recent'] as const" :key="key">
              <button
                v-if="key !== 'recent' || (additions.length && !group)"
                :aria-pressed="filter === key"
                :class="
                  filter === key
                    ? 'bg-sim-800 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                "
                class="min-h-10 rounded-full px-2 sm:px-3"
                @click="filter = key"
              >
                {{
                  t(
                    (
                      {
                        all: 'すべて',
                        owned: '登録済み',
                        missing: '未登録',
                        recent: '今回獲得'
                      } as const
                    )[key]
                  )
                }}
              </button>
            </template>
            <span aria-live="polite" class="ml-auto font-normal text-slate-600">{{
              t('{n}機種', { n: items.length })
            }}</span>
          </div>
        </div>
        <div v-if="!items.length" class="py-6 text-center text-sm text-slate-600">
          <p>{{ t('表示する機器がありません') }}</p>
          <button
            class="mt-3 rounded-xl bg-sim-50 p-3 font-bold text-sim-900"
            @click="selectGroup()"
          >
            {{ t('絞り込みを解除') }}
          </button>
        </div>
        <div class="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
          <button
            v-for="(id, i) in items"
            :key="id"
            :data-testid="'card-' + id"
            class="flex min-w-0 scroll-mt-28 flex-col overflow-hidden rounded-xl border text-left hover:border-sim-500 focus-visible:ring-2 focus-visible:ring-sim-600"
            :class="
              entry(book, id).collected ? 'border-sim-300 bg-white' : 'border-slate-200 bg-white'
            "
            @click="open(id)"
          >
            <div
              class="relative flex h-24 [@media(max-height:620px)]:h-16 w-full justify-center overflow-hidden sm:h-28"
              :class="
                entry(book, id).collected ? 'bg-linear-to-b from-sim-50 to-sim-100' : 'bg-slate-100'
              "
            >
              <SvgIcon
                v-if="!entry(book, id).collected"
                data-testid="unknown-device"
                :path="mdiHelp"
                :size="48"
                class="self-center rounded-full bg-white p-1.5 text-slate-500 shadow-sm ring-1 ring-slate-200"
              />
              <img
                v-else-if="poster(id)"
                :src="poster(id)"
                alt=""
                :loading="i < 6 ? 'eager' : 'lazy'"
                class="h-full w-full object-contain"
                width="160"
                height="112"
              />
              <span
                class="absolute top-1.5 left-1.5 rounded-md bg-white/90 px-1 text-[11px] font-bold tabular-nums text-slate-600"
                >{{ String(DEVICES.indexOf(id) + 1).padStart(2, '0') }}</span
              >
              <span
                v-if="additions.includes(id)"
                class="absolute top-1.5 right-1.5 rounded-md bg-amber-300 px-1.5 text-[11px] font-black text-amber-950"
                >{{ t('NEW') }}</span
              >
            </div>
            <div class="flex flex-1 flex-col gap-1 p-2.5">
              <strong class="text-[13px] leading-snug sm:text-sm">{{
                entry(book, id).collected ? t(NAMES[id]) : t('？？？')
              }}</strong>
              <span
                class="mt-auto flex items-center gap-1 text-xs"
                :class="entry(book, id).collected ? 'font-bold text-sim-800' : 'text-slate-600'"
              >
                <SvgIcon
                  :path="entry(book, id).collected ? mdiCheckDecagram : mdiLockOutline"
                  :size="15"
                />
                {{
                  entry(book, id).collected
                    ? t('登録済み')
                    : entry(book, id).rate
                      ? (entry(book, id).rate / 10).toFixed(1) + '%'
                      : t('未登録')
                }}
                <SvgIcon
                  v-if="id === RARE"
                  :path="mdiStarFourPoints"
                  :size="14"
                  class="text-amber-600"
                />
              </span>
            </div>
          </button>
        </div>
      </template>
    </template>
    <p v-if="failed" role="status" class="mt-2 text-xs text-amber-900">
      {{
        account
          ? t('ログイン記録を同期できませんでした。')
          : t('このブラウザに成績を保存できませんでした。')
      }}
    </p>
    <p v-else-if="account" class="mt-2 text-[11px] text-slate-500">
      {{ t('図鑑と成績はログイン中のアカウントに保存します。') }}
    </p>
  </div>
</template>
