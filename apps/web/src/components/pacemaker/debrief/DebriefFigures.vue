<script setup lang="ts">
/**
 * 結果のページの解説の図(2026-12-11 オーナー決定): 模式図・注釈つきの決め手の波形・タイミングの図・リードの測定値の推移。
 * 注釈つきの波形は、同じコアをこの症例で回して作る(Worker の record。プレイの記録とは別)
 */
import { onMounted, ref } from 'vue'
import { useT } from '@/i18n'
import type { RecordingRequest } from '@/sim/pacemaker/episodes'
import { stripRequest } from '@/sim/pacemaker/figures'
import type { ScenarioDoc } from '@/sim/pacemaker/scenarioDoc'
import type { SimEvent } from '@/sim/pacemaker/types'
import KeyStrip from './KeyStrip.vue'
import LeadTrends from './LeadTrends.vue'
import SchematicHeart from './SchematicHeart.vue'
import TimingDiagram from './TimingDiagram.vue'

export interface StripRecording {
  samples: Float32Array
  events: SimEvent[]
  channels: number
}

const props = defineProps<{
  doc: ScenarioDoc
  scenarioId: string
  record: (request: RecordingRequest) => Promise<StripRecording>
}>()
const t = useT()

const figures = props.doc.debrief.figures
const atrialLead = !!props.doc.history?.leads.a || /^D|^A/.test(props.doc.device.mode)
const dualMode = /^D/.test(props.doc.device.mode)

const strip = ref<StripRecording | null>(null)
const stripState = ref<'idle' | 'loading' | 'failed'>('idle')

onMounted(() => {
  if (!figures?.strip) return
  stripState.value = 'loading'
  props
    .record(stripRequest(figures.strip, props.scenarioId))
    .then(result => {
      strip.value = result
      stripState.value = 'idle'
    })
    .catch(() => (stripState.value = 'failed'))
})
</script>

<template>
  <div class="mt-4 space-y-3" data-testid="pm-debrief-figures">
    <SchematicHeart
      v-if="figures?.schematic"
      :marks="figures.schematic.marks"
      :atrial-lead="atrialLead"
    />
    <template v-if="figures?.strip">
      <KeyStrip
        v-if="strip"
        :spec="figures.strip"
        :samples="strip.samples"
        :events="strip.events"
        :channels="strip.channels"
        :atrial-lead="atrialLead"
      />
      <p v-else class="rounded-xl border border-slate-200 p-3 text-sm text-slate-500">
        {{
          stripState === 'failed'
            ? t('決め手の波形を作れませんでした。')
            : t('決め手の波形を作っています…')
        }}
      </p>
    </template>
    <TimingDiagram v-if="figures?.timing && dualMode" :device="doc.device" />
    <LeadTrends
      v-if="doc.history && Object.keys(doc.history.leads).length"
      :leads="doc.history.leads"
    />
  </div>
</template>
