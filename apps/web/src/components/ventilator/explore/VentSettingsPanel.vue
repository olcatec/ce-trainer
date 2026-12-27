<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import VentDomControls from '@/components/ventilator/VentDomControls.vue'
import { useT } from '@/i18n'
import { SettingsCanvas } from '@/sim/ventilator/explore/SettingsCanvas'
import type { PanelModel } from '@/sim/ventilator/screen/panelModel'
import type { ActualBreaths } from '@/sim/ventilator/screen/settingsDiagramView'

const props = defineProps<{ panel: PanelModel; actual: ActualBreaths }>()
const emit = defineEmits<{ reset: [] }>()
const t = useT()
const canvas = ref<HTMLCanvasElement>()
const version = ref(0)
const failed = ref(false)
let renderer: SettingsCanvas | undefined
let observer: ResizeObserver | undefined
let disposed = false
const error = ref(props.panel.error)
const off = props.panel.onChange(() => {
  version.value++
  error.value = props.panel.error
})

watch(
  () => props.actual,
  actual => renderer?.setActual(actual)
)
onMounted(async () => {
  const el = canvas.value
  if (!el) return
  try {
    const instance = await SettingsCanvas.create(el, props.panel, t)
    if (disposed) return instance.destroy()
    renderer = instance
    renderer.setActual(props.actual)
    renderer.fit(el.clientWidth)
    observer = new ResizeObserver(() => renderer?.fit(el.clientWidth))
    observer.observe(el)
  } catch {
    failed.value = true
  }
})
onUnmounted(() => {
  disposed = true
  off()
  observer?.disconnect()
  renderer?.destroy()
})
</script>

<template>
  <section class="min-w-0" data-testid="lung-settings">
    <div class="mb-2 flex items-center justify-between gap-2">
      <h2 class="font-bold text-slate-900">{{ t('人工呼吸器の設定') }}</h2>
      <button
        type="button"
        data-testid="lung-settings-reset"
        class="rounded-lg border border-slate-300 bg-white px-2 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
        @click="emit('reset')"
      >
        {{ t('設定を初期値に戻す') }}
      </button>
    </div>
    <canvas
      v-show="!failed"
      ref="canvas"
      data-testid="lung-settings-canvas"
      class="block h-auto w-full rounded-xl"
      :aria-label="t('人工呼吸器の設定')"
    />
    <VentDomControls
      :panel="panel"
      :version="version"
      :view="null"
      settings-only
      :class="failed ? 'not-sr-only' : ''"
    />
    <p v-if="error" role="alert" class="mt-2 text-sm font-bold text-red-700">{{ error }}</p>
  </section>
</template>
