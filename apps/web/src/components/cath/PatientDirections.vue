<script setup lang="ts">
import { computed } from 'vue'
import { useT } from '@/i18n'
import { patientDirections } from '@/sim/cath/review/patientDirections'
import type { CarmAngles } from '@/sim/shared/xray/carmCamera'

const props = defineProps<{ angles: CarmAngles }>()
const t = useT()
const directions = computed(() => patientDirections(props.angles))
</script>

<template>
  <svg
    class="pointer-events-none absolute z-10 rounded-full bg-slate-950/60"
    viewBox="-48 -48 96 96"
    role="img"
    :aria-label="t('患者の向き。手前は明るく、奥は暗く表示します')"
    data-testid="cath-patient-directions"
  >
    <line
      v-for="p in directions"
      :key="'axis' + p.label"
      :x2="p.x"
      :y2="p.y"
      :stroke="p.color"
      :stroke-dasharray="p.depth < -0.1 ? '3 3' : undefined"
      stroke-width="2"
    />
    <g v-for="p in directions" :key="p.label" :transform="`translate(${p.x} ${p.y})`">
      <circle r="10" :fill="p.depth < -0.1 ? '#1e293b' : p.color" :stroke="p.color" />
      <text
        text-anchor="middle"
        y="5"
        font-size="14"
        font-weight="bold"
        :fill="p.depth < -0.1 ? p.color : '#020617'"
      >
        {{ t(p.label) }}
      </text>
    </g>
  </svg>
</template>
