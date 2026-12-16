<script setup lang="ts">
/**
 * 「冠動脈を作って学ぶ」の病変のメニュー(3D の中に重ねる。2026-12-16 オーナー決定)。
 * 区域の番号を選ぶ → 病変の種類(全部をカテゴリごとに並べる)を選ぶと、その区域に置く(1 つの区域に 1 つ。置き換え)。
 * 長さ・位置・偏心は選ばせない(lesionCatalog.ts でランダム)。病変をすべて消すボタンと、区域の病変を消すボタンを置く
 */
import { mdiArrowLeft, mdiClose, mdiDeleteOutline } from '@mdi/js'
import { computed, ref } from 'vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { useT } from '@/i18n'
import type { LesionSpec } from '@/sim/cath/lesionSpec'
import { SEGMENT_GROUPS } from '@/sim/cath/quiz/findings'
import { LESION_CATEGORIES, presetOf, type LesionPreset } from '@/sim/cath/explore/lesionCatalog'

const props = defineProps<{
  lesions: readonly LesionSpec[]
  /** いまの走行にある区域(読み込むまでは null。そのときは全部押せる) */
  present: ReadonlySet<string> | null
}>()
const emit = defineEmits<{
  place: [segment: string, preset: LesionPreset]
  remove: [segment: string]
  clear: []
  close: []
}>()
const t = useT()

/** 種類を選んでいる区域(null は区域を選ぶ段) */
const segment = ref<string | null>(null)

const bySegment = computed(() => new Map(props.lesions.map(lesion => [lesion.segment, lesion])))
const current = computed(() => (segment.value ? bySegment.value.get(segment.value) : undefined))
const currentPreset = computed(() => (current.value ? presetOf(current.value) : null))
const absent = (value: string) => !!props.present && !props.present.has(value)
/** 区域のボタンに添える、置いた病変の短い印 */
const short = (lesion: LesionSpec) => (lesion.kind === 'cto' ? 'CTO' : `${lesion.severity_pct}%`)
const presetText = (preset: LesionPreset) => preset.text ?? t(preset.label!)

function choose(preset: LesionPreset): void {
  if (!segment.value) return
  emit('place', segment.value, preset)
}
function remove(): void {
  if (!segment.value) return
  emit('remove', segment.value)
  segment.value = null
}
</script>

<template>
  <div
    class="absolute inset-1 z-30 touch-pan-y overflow-y-auto overscroll-contain rounded-lg bg-slate-950/90 p-2 text-white shadow-xl ring-1 ring-white/15 backdrop-blur-sm"
    role="dialog"
    :aria-label="t('病変')"
    data-testid="cath-explore-lesion-menu"
  >
    <!-- 区域を選ぶ -->
    <template v-if="!segment">
      <div class="mb-2 flex items-center gap-1.5">
        <p class="flex-1 text-xs font-bold">{{ t('病変を置く区域') }}</p>
        <button
          type="button"
          class="flex items-center gap-1 rounded-md bg-white/10 px-2 py-1 text-[11px] font-bold text-white/90 hover:bg-white/20 disabled:opacity-30"
          :disabled="!lesions.length"
          data-testid="cath-explore-clear"
          @click="emit('clear')"
        >
          <SvgIcon :path="mdiDeleteOutline" :size="14" />
          {{ t('病変をすべて消す') }}
        </button>
        <button
          type="button"
          class="rounded-md bg-white/10 p-1 text-white/90 hover:bg-white/20"
          :aria-label="t('閉じる')"
          data-testid="cath-explore-lesion-menu-close"
          @click="emit('close')"
        >
          <SvgIcon :path="mdiClose" :size="16" />
        </button>
      </div>
      <div v-for="group in SEGMENT_GROUPS" :key="group.vessel" class="mb-1.5">
        <p class="mb-0.5 text-[10px] text-white/60">{{ t(group.label) }}</p>
        <div class="flex flex-wrap gap-1">
          <button
            v-for="item in group.segments"
            :key="item"
            type="button"
            :class="[
              'font-num flex min-w-11 flex-col items-center rounded-md px-1.5 py-1 text-xs leading-tight font-bold transition disabled:opacity-30',
              bySegment.get(item)
                ? 'bg-yellow-300/20 text-yellow-100 ring-1 ring-yellow-300/70'
                : 'bg-white/10 text-white hover:bg-white/20'
            ]"
            :disabled="absent(item) && !bySegment.get(item)"
            :title="absent(item) ? t('この走行には無い区域') : undefined"
            :data-testid="`cath-explore-seg-${item}`"
            @click="segment = item"
          >
            #{{ item }}
            <span v-if="bySegment.get(item)" class="text-[9px] font-normal">{{
              short(bySegment.get(item)!)
            }}</span>
          </button>
        </div>
      </div>
    </template>

    <!-- 種類を選ぶ -->
    <template v-else>
      <div class="mb-2 flex items-center gap-1.5">
        <button
          type="button"
          class="rounded-md bg-white/10 p-1 text-white/90 hover:bg-white/20"
          :aria-label="t('区域を選び直す')"
          data-testid="cath-explore-lesion-back"
          @click="segment = null"
        >
          <SvgIcon :path="mdiArrowLeft" :size="16" />
        </button>
        <p class="font-num flex-1 text-xs font-bold">
          {{ t('#{segment} の病変', { segment }) }}
        </p>
        <button
          v-if="current"
          type="button"
          class="flex items-center gap-1 rounded-md bg-white/10 px-2 py-1 text-[11px] font-bold text-white/90 hover:bg-white/20"
          data-testid="cath-explore-remove-segment"
          @click="remove"
        >
          <SvgIcon :path="mdiDeleteOutline" :size="14" />
          {{ t('消す') }}
        </button>
        <button
          type="button"
          class="rounded-md bg-white/10 p-1 text-white/90 hover:bg-white/20"
          :aria-label="t('閉じる')"
          data-testid="cath-explore-lesion-menu-close"
          @click="emit('close')"
        >
          <SvgIcon :path="mdiClose" :size="16" />
        </button>
      </div>
      <div v-for="category in LESION_CATEGORIES" :key="category.label" class="mb-1.5">
        <p class="mb-0.5 text-[10px] text-white/60">{{ t(category.label) }}</p>
        <div class="flex flex-wrap gap-1">
          <button
            v-for="preset in category.presets"
            :key="preset.id"
            type="button"
            :class="[
              'rounded-md px-2 py-1 text-[11px] font-bold transition',
              currentPreset?.id === preset.id
                ? 'bg-teal-500 text-white'
                : 'bg-white/10 text-white/90 hover:bg-white/20'
            ]"
            :aria-pressed="currentPreset?.id === preset.id"
            :data-testid="`cath-explore-type-${preset.id}`"
            @click="choose(preset)"
          >
            {{ presetText(preset) }}
          </button>
        </div>
      </div>
    </template>
  </div>
</template>
