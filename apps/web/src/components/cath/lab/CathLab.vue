<script setup lang="ts">
/**
 * X 線レンダラーの調整の画面(/cath/lab/)。角度・心拍・レンダラーの数値を動かしながら、その場で描いて確かめる。
 * 開発と監修のための画面で、どこからもリンクしない。文言は i18n の一覧に入れていない。
 * 描いている形と背景は測定用の仮のもの(sim/cath/spike/)で、本物の解剖ではない
 */
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue'
import type { CatheterSpec, RefluxSpec } from '@/sim/cath/aortaCore'
import { DEFAULT_TREE, type TreeSpec } from '@/sim/cath/coronaryCore'
import { DISPLAY_MODES, PARAM_GROUPS, parseParams, VIEW_PRESETS } from '@/sim/cath/lab/labControls'
import type { Rhythm } from '@/sim/cath/core'
import { createSpikeScene, DEFAULT_RHYTHM, type SpikeScene } from '@/sim/cath/spike/spikeScene'
import { DEFAULT_CATHETER, defaultInjection } from '@/sim/cath/spike/testAorta'
import { angleLabel } from '@/sim/shared/xray/carmCamera'
import { CINE_PARAMS } from '@/sim/cath/xray/cineParams'
import type { ChannelName, XrayParams } from '@/sim/shared/xray/params'
import AnatomyPanel from './AnatomyPanel.vue'
import CatheterPanel from './CatheterPanel.vue'
import LesionPanel from './LesionPanel.vue'
import WallPanel from './WallPanel.vue'
import LabSlider from './LabSlider.vue'

const FPS = 15
const canvas = ref<HTMLCanvasElement | null>(null)
const scene = shallowRef<SpikeScene | null>(null)
const status = ref('準備しています…')
const params = reactive<XrayParams>({ ...CINE_PARAMS })
const view = reactive({ lao: -30, cranial: -25 })
const rhythm = reactive<Required<Rhythm>>({ ...DEFAULT_RHYTHM } as Required<Rhythm>)
const catheter = ref<CatheterSpec>({ ...DEFAULT_CATHETER })
const injection = ref<RefluxSpec>(defaultInjection(DEFAULT_CATHETER.vessel))
const engagementNote = ref('')
const anatomy = ref<TreeSpec>({ ...DEFAULT_TREE })
const showSegments = ref(false)
/** 両側同時の造影(CTO だけ) */
const dual = ref(false)
const wallSegments = ref<number[]>([])
const marks = ref<{ label: string; x: number; y: number }[]>([])
const playing = ref(true)
const frame = ref(0)
const autoExposure = ref(true)
const noNoise = ref(false)
/** 肺紋理を入れるか */
const lungMarkings = ref(true)
const display = ref<ChannelName | 'normal'>('normal')
const fps = ref(0)
const pasted = ref('')
const message = ref('')

const loopFrames = computed(() => Math.round((scene.value?.loopSeconds ?? 7) * FPS))
const seconds = computed(() => (frame.value % loopFrames.value) / FPS)

let _raf = 0
let _lastDraw = -Infinity
let _dirty = true
let _needsCalibration = true
let _drawn = 0
let _fpsSince = 0

function _draw(): void {
  const current = scene.value
  if (!current) return
  current.xray.params = {
    ...params,
    ...(noNoise.value ? { quantumNoise: 0, readNoise: 0 } : {})
  }
  if (autoExposure.value && _needsCalibration) {
    params.windowCenter = current.calibrate(view)
    current.xray.params = { ...current.xray.params, windowCenter: params.windowCenter }
    _needsCalibration = false
  }
  current.xray.debugChannel = display.value === 'normal' ? null : display.value
  current.renderAt(seconds.value, view, frame.value)
  marks.value = showSegments.value ? current.segmentMarks() : []
  _dirty = false
}

function _tick(now: number): void {
  _raf = requestAnimationFrame(_tick)
  if (!scene.value) return
  if (playing.value && now - _lastDraw >= 1000 / FPS - 1) {
    frame.value++
    _lastDraw = now
    _dirty = true
    _drawn++
  }
  if (_dirty) _draw()
  if (now - _fpsSince >= 1000) {
    fps.value = Math.round((_drawn * 1000) / (now - _fpsSince))
    _drawn = 0
    _fpsSince = now
  }
}

/** 角度・心拍・減弱・視野が変わったら、明るさを測り直す(階調の値を自分で動かしたときは測り直さない) */
const _calibrationInputs = () =>
  [
    view.lao,
    view.cranial,
    rhythm.heartRateBpm,
    rhythm.breath,
    params.muBone,
    params.muSoft,
    params.fieldOfView
  ].join()
watch(_calibrationInputs, () => {
  _needsCalibration = true
  _dirty = true
})
watch(rhythm, next => scene.value?.setRhythm({ ...next }))

function _describeEngagement(): void {
  const engaged = scene.value?.engagement()
  if (!engaged) return
  const side = engaged.vessel === 'lca' ? '左冠動脈' : '右冠動脈'
  engagementNote.value =
    engaged.contactAngleDeg === null
      ? `${side}にかかっています(対側の壁の支えなし)。造影されるのは${side}だけ`
      : `${side}にかかっています(腕と対側の壁の角度 ${engaged.contactAngleDeg.toFixed(0)}°)。造影されるのは${side}だけ`
}
watch(catheter, (spec, before) => {
  scene.value?.setCatheter(spec)
  // かける冠動脈が変わったら、注入はその冠動脈の既定の値に戻す
  if (spec.vessel !== before.vessel) injection.value = defaultInjection(spec.vessel)
  _describeEngagement()
  _dirty = true
})
watch(anatomy, spec => {
  scene.value?.setAnatomy(spec)
  wallSegments.value = scene.value?.wallSegments() ?? []
  _needsCalibration = true
  _dirty = true
})
watch(showSegments, () => (_dirty = true))
watch(dual, on => {
  scene.value?.setDual(on)
  _dirty = true
})
watch(lungMarkings, on => {
  scene.value?.setLungMarkings(on)
  _needsCalibration = true
  _dirty = true
})
watch(injection, spec => {
  scene.value?.setInjection(spec)
  _dirty = true
})
watch([params, noNoise, display, frame, autoExposure], () => (_dirty = true), { deep: true })

function step(delta: number): void {
  playing.value = false
  frame.value = (frame.value + delta + loopFrames.value) % loopFrames.value
}

function recalibrate(): void {
  _needsCalibration = true
  _dirty = true
}

function reset(): void {
  Object.assign(params, CINE_PARAMS)
  recalibrate()
  message.value = '既定の値に戻しました'
}

async function copyParams(): Promise<void> {
  const text = JSON.stringify(
    {
      ...params,
      view: { ...view },
      rhythm: { ...rhythm },
      catheter: catheter.value,
      injection: injection.value,
      anatomy: anatomy.value,
      lungMarkings: lungMarkings.value
    },
    null,
    2
  )
  try {
    await navigator.clipboard.writeText(text)
    message.value = '設定をコピーしました'
  } catch {
    pasted.value = text
    message.value = 'コピーできなかったので、下の欄に出しました'
  }
}

function loadParams(): void {
  const next = parseParams(pasted.value, { ...params })
  if (!next) {
    message.value = '読み込めませんでした(JSON の形を確かめてください)'
    return
  }
  Object.assign(params, next)
  autoExposure.value = false
  message.value = '設定を読み込みました(明るさの自動は切りました)'
}

onMounted(async () => {
  try {
    const created = await createSpikeScene(canvas.value!)
    if (!created.xray.capabilities.ok) {
      status.value = `この端末ではその場で描けません: ${created.xray.capabilities.reason}`
      return
    }
    scene.value = created
    wallSegments.value = created.wallSegments()
    _describeEngagement()
    status.value = `GPU: ${created.xray.capabilities.gpu || '(取れない)'}`
    _raf = requestAnimationFrame(_tick)
  } catch (error) {
    status.value = `始められませんでした: ${error instanceof Error ? error.message : String(error)}`
  }
})
onBeforeUnmount(() => cancelAnimationFrame(_raf))

const BUTTON = 'rounded-lg border border-slate-300 px-3 py-1.5 text-xs hover:bg-slate-50'
</script>

<template>
  <div class="grid gap-4 lg:grid-cols-[minmax(0,512px)_1fr]" data-testid="cath-lab">
    <div>
      <div class="relative w-full max-w-[512px]">
        <canvas
          ref="canvas"
          width="512"
          height="512"
          class="aspect-square w-full rounded-lg bg-black"
          data-testid="cath-lab-canvas"
        ></canvas>
        <span
          v-for="mark in marks"
          :key="mark.label"
          class="font-num pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded bg-amber-300/85 px-1 text-[11px] leading-4 font-bold text-slate-900"
          :style="{ left: `${mark.x * 100}%`, top: `${mark.y * 100}%` }"
          data-testid="cath-lab-segment"
          >{{ mark.label }}</span
        >
      </div>
      <p class="font-num mt-2 text-sm font-bold" data-testid="cath-lab-angle">
        {{ angleLabel(view) }}
        <span class="ml-2 font-normal text-slate-500"
          >{{ seconds.toFixed(2) }} 秒・{{ fps }} fps</span
        >
      </p>
      <p class="mt-1 text-xs text-slate-500" data-testid="cath-lab-status">{{ status }}</p>
      <div class="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" :class="BUTTON" @click="playing = !playing">
          {{ playing ? '止める' : '再生' }}
        </button>
        <button type="button" :class="BUTTON" @click="step(-1)">◀ 1 コマ</button>
        <button type="button" :class="BUTTON" @click="step(1)">1 コマ ▶</button>
        <input
          v-model.number="frame"
          type="range"
          min="0"
          :max="loopFrames - 1"
          class="min-w-32 flex-1 accent-teal-700"
          aria-label="時刻"
          @input="playing = false"
        />
      </div>
    </div>

    <div class="space-y-4">
      <section>
        <h2 class="text-sm font-bold">角度・心拍・呼吸</h2>
        <div class="mt-2 flex flex-wrap gap-1.5">
          <button
            v-for="preset in VIEW_PRESETS"
            :key="preset.label"
            type="button"
            :class="BUTTON"
            @click="Object.assign(view, preset.angles)"
          >
            {{ preset.label }}
          </button>
        </div>
        <div class="mt-2 space-y-1.5">
          <LabSlider
            v-model="view.lao"
            label="LAO(+)/ RAO(−)"
            :min="-90"
            :max="90"
            :step="1"
            unit="°"
          />
          <LabSlider
            v-model="view.cranial"
            label="頭側(+)/ 尾側(−)"
            :min="-45"
            :max="45"
            :step="1"
            unit="°"
          />
          <LabSlider
            v-model="rhythm.heartRateBpm"
            label="心拍数"
            :min="40"
            :max="120"
            :step="1"
            unit=" /分"
          />
          <LabSlider
            v-model="rhythm.rrJitterMs"
            label="RR のゆらぎ(±)"
            :min="0"
            :max="60"
            :step="1"
            unit=" ms"
          />
          <label class="flex items-center gap-2 text-sm">
            呼吸
            <select
              v-model="rhythm.breath"
              class="rounded-lg border border-slate-300 px-2 py-1.5"
              data-testid="cath-lab-breath"
            >
              <option value="hold">息止め</option>
              <option value="quiet">安静の呼吸</option>
            </select>
          </label>
        </div>
      </section>

      <AnatomyPanel v-model:spec="anatomy" v-model:show-segments="showSegments" />

      <LesionPanel v-model:spec="anatomy" v-model:dual="dual" />
      <WallPanel v-model:spec="anatomy" :segments="wallSegments" />

      <CatheterPanel
        v-model:catheter="catheter"
        v-model:injection="injection"
        :note="engagementNote"
      />

      <section>
        <h2 class="text-sm font-bold">表示</h2>
        <div class="mt-2 flex flex-wrap items-center gap-3 text-xs">
          <select v-model="display" class="rounded-lg border border-slate-300 px-2 py-1.5">
            <option v-for="mode in DISPLAY_MODES" :key="mode.value" :value="mode.value">
              {{ mode.label }}
            </option>
          </select>
          <label class="flex items-center gap-1.5">
            <input v-model="noNoise" type="checkbox" class="accent-teal-700" />ノイズなし
          </label>
          <label class="flex items-center gap-1.5">
            <input
              v-model="lungMarkings"
              type="checkbox"
              class="accent-teal-700"
              data-testid="cath-lab-lung-markings"
            />肺紋理
          </label>
          <label class="flex items-center gap-1.5">
            <input v-model="autoExposure" type="checkbox" class="accent-teal-700" />
            明るさを自動で合わせる
          </label>
          <button type="button" :class="BUTTON" @click="recalibrate">いま測り直す</button>
        </div>
      </section>

      <section v-for="group in PARAM_GROUPS" :key="group.title">
        <h2 class="text-sm font-bold">{{ group.title }}</h2>
        <div class="mt-2 space-y-1.5">
          <LabSlider
            v-for="control in group.controls"
            :key="control.key"
            v-model="params[control.key]"
            :label="control.label"
            :min="control.min"
            :max="control.max"
            :step="control.step"
            :disabled="control.key === 'windowCenter' && autoExposure"
          />
        </div>
      </section>

      <section>
        <h2 class="text-sm font-bold">設定の持ち出し</h2>
        <div class="mt-2 flex flex-wrap gap-2">
          <button type="button" :class="BUTTON" @click="copyParams">設定をコピー</button>
          <button type="button" :class="BUTTON" @click="loadParams">下の欄から読み込む</button>
          <button type="button" :class="BUTTON" @click="reset">既定に戻す</button>
        </div>
        <textarea
          v-model="pasted"
          rows="3"
          class="font-num mt-2 w-full rounded-lg border border-slate-300 p-2 text-xs"
          placeholder="コピーした設定(JSON)を貼り付けて「下の欄から読み込む」"
        ></textarea>
        <p v-if="message" class="mt-1 text-xs text-teal-800" role="status">{{ message }}</p>
      </section>
    </div>
  </div>
</template>
