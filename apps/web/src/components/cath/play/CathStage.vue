<script setup lang="ts">
/**
 * 心カテのプレイの画面: 造影(その場で描く)・角度の操作・左右のカテーテル・よく使う角度・患者と C アームの 3D。
 * PC は横長(造影の右に 3D と操作)、スマホは縦長(造影の下にジョイパッドと操作。3D は「C アームを表示」を押したときだけ、
 * ジョイパッドの横に出す。造影・3D・ジョイパッドが 1 画面に収まり、動かしながら両方を見られる)。
 * スマホの 3D は、同時の表示が不安定なので当面出さない(ROOM_ON_PHONE。2026-12-13 オーナー指示)。
 * 角度: PC はドラッグか矢印キー、スマホはジョイパッド。実機に無い操作(所見入力に進む など)はキャンバスの外に置く
 */
import { mdiClipboardTextOutline, mdiCubeOutline } from '@mdi/js'
import { computed, onBeforeUnmount, onMounted, ref, toRef } from 'vue'
import DifficultyBadge from '@/components/gamification/DifficultyBadge.vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import type { Difficulty } from '@/gamification/difficulty'
import { useT } from '@/i18n'
import type { VesselName } from '@/sim/cath/aortaCore'
import { roundAngles, STANDARD_VIEWS } from '@/sim/cath/quiz/angleControl'
import type { CathCaseDoc } from '@/sim/cath/quiz/caseDoc'
import { angleLabel, type CarmAngles } from '@/sim/shared/xray/carmCamera'
import CarmView from './CarmView.vue'
import CathApproach from '@/components/cath/CathApproach.vue'
import AngleSliders from './AngleSliders.vue'
import JoyPad from './JoyPad.vue'
import { useAngleInput } from './useAngleInput'
import { useCathScene } from './useCathScene'

const props = defineProps<{
  doc: CathCaseDoc
  active: boolean
  /** 症例の難易度(点の倍率。プレイ中も見せる) */
  difficulty?: Difficulty
}>()
const emit = defineEmits<{ finish: [] }>()
const t = useT()

const canvas = ref<HTMLCanvasElement | null>(null)
const scene = useCathScene(canvas, props.doc, toRef(props, 'active'))
const { angles, vessel, state, renderer } = scene
const shown = computed(() => roundAngles(angles))
/** スマホでも「C アームを表示」を出すか(同時の表示が不安定なので、当面は出さない。2026-12-13 オーナー指示) */
const ROOM_ON_PHONE = false
const showRoom = ref(false)
/** スマホで 3D をジョイパッドの横に出しているか */
const roomBesidePad = computed(() => !wide.value && showRoom.value)

/** PC の幅(横に 3D を出す)か */
const _wideQuery = window.matchMedia('(min-width: 1024px)')
const wide = ref(_wideQuery.matches)
const _onWide = () => (wide.value = _wideQuery.matches)
const roomProps = computed(() => ({
  angles: shown.value,
  renderer: renderer.value,
  standalone: state.value === 'unsupported' || state.value === 'failed'
}))

const VESSELS: { value: VesselName; label: 'LCA(左冠動脈)' | 'RCA(右冠動脈)' }[] = [
  { value: 'lca', label: 'LCA(左冠動脈)' },
  { value: 'rca', label: 'RCA(右冠動脈)' }
]

const input = useAngleInput(angles, () => props.active)

function preset(view: CarmAngles): void {
  Object.assign(angles, view)
}

onMounted(() => {
  window.addEventListener('keydown', input.onKey)
  _wideQuery.addEventListener('change', _onWide)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', input.onKey)
  _wideQuery.removeEventListener('change', _onWide)
})

defineExpose({ summary: scene.summary })

const CHIP = 'rounded-lg border px-2.5 py-1.5 text-xs font-medium transition'
</script>

<template>
  <!-- 透視の上限(画面高から 7rem 引いた正方形)に、操作列(最大 39rem)と間隔を足す -->
  <div
    class="mx-auto grid gap-4 lg:max-w-[max(82rem,calc(100dvh+33rem))] lg:grid-cols-[minmax(0,1fr)_clamp(22.5rem,calc(50%_-_15rem),39rem)]"
    data-testid="cath-stage"
  >
    <div>
      <div
        class="relative mx-auto w-full max-w-[calc(100vh-11rem)] min-w-0 lg:max-w-[calc(100dvh-7rem)]"
      >
        <canvas
          ref="canvas"
          width="512"
          height="512"
          class="block aspect-square w-full rounded-lg bg-black outline-none"
          :class="wide ? 'cursor-grab active:cursor-grabbing' : ''"
          tabindex="0"
          :aria-label="t('冠動脈造影の透視。ドラッグか矢印キーで C アームの角度を変えます')"
          data-testid="cath-canvas"
          @pointerdown="input.dragStart"
          @pointermove="input.dragMove"
          @pointerup="input.dragEnd"
          @pointercancel="input.dragEnd"
        />
        <span
          class="font-num pointer-events-none absolute top-2 left-2 text-sm font-bold text-white/90"
          data-testid="cath-angle"
          >{{ angleLabel(shown) }}</span
        >
        <span
          class="font-num pointer-events-none absolute top-2 right-2 text-sm font-bold text-white/90"
          >{{ vessel === 'lca' ? 'LCA' : 'RCA' }}</span
        >
        <p
          v-if="state !== 'ready'"
          class="absolute inset-0 grid place-items-center px-6 text-center text-sm text-white/80"
          data-testid="cath-scene-state"
        >
          {{
            state === 'loading'
              ? t('準備しています…')
              : state === 'unsupported'
                ? t('この端末では造影をその場で描けません。')
                : state === 'lost'
                  ? t('表示が止まりました。戻らないときはページを読み込み直してください。')
                  : t('造影を始められませんでした。')
          }}
        </p>
      </div>
      <p class="mt-2 hidden text-center text-xs text-slate-500 lg:block">
        {{ t('ドラッグ・矢印キー(Shift で 5° ずつ)・右のスライダーで角度を変えます。') }}
      </p>
    </div>

    <aside class="space-y-4 lg:space-y-2 lg:[@media(min-height:960px)]:space-y-4">
      <DifficultyBadge v-if="difficulty" :difficulty="difficulty" />
      <!-- 高さの限られた PC でも下の操作と「所見入力に進む」の場所を確保する -->
      <CarmView
        v-if="wide"
        v-bind="roomProps"
        class="[&>canvas]:max-h-[max(12rem,calc(100dvh-33.5rem))]"
        data-testid="cath-room-view"
      />
      <div role="radiogroup" :aria-label="t('造影する冠動脈')" class="grid grid-cols-2 gap-2">
        <button
          v-for="item in VESSELS"
          :key="item.value"
          type="button"
          role="radio"
          :aria-checked="vessel === item.value"
          :class="[
            'rounded-xl border px-3 py-2 text-sm font-bold',
            vessel === item.value
              ? 'border-teal-600 bg-teal-50 text-teal-900'
              : 'border-slate-300 text-slate-700 hover:border-teal-500'
          ]"
          :data-testid="`cath-vessel-${item.value}`"
          @click="scene.setVessel(item.value)"
        >
          {{ t(item.label) }}
        </button>
      </div>
      <CathApproach v-model="scene.approach.value" />
      <AngleSliders v-if="wide" :angles="shown" @change="next => Object.assign(angles, next)" />
      <div class="flex flex-wrap items-start gap-4">
        <JoyPad v-if="!wide" @move="input.padMove" />
        <CarmView
          v-if="roomBesidePad"
          v-bind="roomProps"
          compact
          class="min-w-0 flex-1"
          data-testid="cath-room-view"
        />
        <div
          class="grid gap-1.5"
          :class="roomBesidePad ? 'basis-full grid-cols-4' : 'flex-1 grid-cols-2'"
          :aria-label="t('よく使う角度')"
          role="group"
        >
          <button
            v-for="view in STANDARD_VIEWS[vessel]"
            :key="view.label"
            type="button"
            :title="t(view.shows)"
            :class="[
              CHIP,
              shown.lao === view.angles.lao && shown.cranial === view.angles.cranial
                ? 'border-teal-600 bg-teal-50 text-teal-900'
                : 'border-slate-300 text-slate-700 hover:border-teal-500'
            ]"
            data-testid="cath-preset"
            @click="preset(view.angles)"
          >
            <span class="font-num">{{ view.label }}</span>
          </button>
        </div>
      </div>
      <div class="flex flex-wrap gap-2">
        <button
          v-if="!wide && ROOM_ON_PHONE"
          type="button"
          class="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          data-testid="cath-show-room"
          :aria-pressed="showRoom"
          @click="showRoom = !showRoom"
        >
          <SvgIcon :path="mdiCubeOutline" :size="18" />
          {{ showRoom ? t('C アームを隠す') : t('C アームを表示') }}
        </button>
        <button
          type="button"
          class="ml-auto inline-flex items-center gap-1 rounded-xl bg-teal-700 px-5 py-2 text-sm font-bold text-white shadow-sm hover:bg-teal-800"
          data-testid="cath-to-findings"
          @click="emit('finish')"
        >
          <SvgIcon :path="mdiClipboardTextOutline" :size="18" />
          {{ t('所見入力に進む') }}
        </button>
      </div>
    </aside>
  </div>
</template>
