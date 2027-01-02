<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{ volumeMl: number; flowLpm: number }>()
// モデルの弛緩位を基準に、呼気終末の膨らみを保つ。大きな容積も枠内に収める模式図。
const expansion = computed(() => 1 - Math.exp(-Math.max(0, props.volumeMl) / 950))
const shape = computed(
  () => `scale(${0.72 + expansion.value * 0.28} ${0.6 + expansion.value * 0.4})`
)
</script>

<template>
  <svg viewBox="-167 -4 334 272" class="h-full w-full" aria-hidden="true">
    <defs>
      <radialGradient id="lung-tissue" cx=".43" cy=".35" r=".72">
        <stop stop-color="#fac1af" />
        <stop offset=".48" stop-color="#dc857e" />
        <stop offset=".8" stop-color="#b05967" />
        <stop offset="1" stop-color="#593e56" />
      </radialGradient>
      <linearGradient id="lung-airway">
        <stop stop-color="#638698" />
        <stop offset=".48" stop-color="#e2f3f6" />
        <stop offset="1" stop-color="#7798a6" />
      </linearGradient>
    </defs>
    <g :transform="shape">
      <g stroke-width="1.5" stroke="#ffc4ac" fill="url(#lung-tissue)">
        <path
          d="M-26 70 C-34 23 -58 10 -87 27 C-130 53 -159 131 -160 192 Q-165 255 -140 250 C-107 238 -94 224 -41 226 Q-13 227 -13 202 C-10 164 -27 132 -24 103 Z"
        />
        <path
          d="M26 73 Q39 -2 87 27 C132 56 156 139 159 192 Q166 255 141 250 C117 244 101 227 61 227 Q34 227 46 208 C68 174 37 163 27 146 Q18 132 26 73 Z"
        />
      </g>
      <path
        d="M-153 144 Q-98 166 -26 115 M-137 215 Q-92 185 -25 114 M145 108 Q109 155 58 197"
        stroke="#773b50"
        stroke-width="2"
        opacity=".7"
        fill="none"
      />
      <g
        v-for="side in [-1, 1]"
        :key="side"
        :transform="`scale(${side} 1)`"
        fill="none"
        stroke-linecap="round"
      >
        <path d="M0 80 Q31 92 53 116" stroke="#c7dce0" stroke-width="16" />
        <path
          d="M53 116 L63 80 M53 116 L88 130 M53 116 Q75 144 79 160"
          stroke="#dce7e7"
          stroke-width="9"
        />
        <path
          d="M63 80 L56 52 M63 80 L89 60 M63 80 L107 86 M88 130 L117 116 M88 130 L121 145 M79 160 L106 172 M79 160 L81 190"
          stroke="#f6e5dc"
          stroke-width="5"
        />
        <path
          d="M46 43 L56 52 L63 37 M81 45 L89 60 L100 61 M122 84 L107 86 L120 99 M121 101 L117 116 L135 118 M137 139 L121 145 L136 156 M139 210 L138 182 L106 172 L124 194 L113 218 M124 194 L129 212 M67 210 L81 190 L96 213"
          stroke="#ffe5d9"
          stroke-width="2.5"
        />
        <path
          v-if="side === -1"
          d="M60 126 L49 171 L37 189 L35 208 M49 171 L33 152 M37 189 L51 205"
          stroke="#ffe5d9"
          stroke-width="3"
        />
      </g>
      <rect x="-10" width="20" height="85" rx="6" fill="url(#lung-airway)" />
      <path v-for="i in 10" :key="i" :d="`M-9 ${i * 7}h18`" stroke="#678b9c" stroke-width="2" />
    </g>
    <path
      v-if="Math.abs(flowLpm) > 0.5"
      :transform="flowLpm > 0 ? '' : 'translate(0 64) scale(1 -1)'"
      d="M-20 8 V54 M-26 46 L-20 54 L-14 46"
      stroke="#5eead4"
      stroke-width="4"
      stroke-linecap="round"
      fill="none"
    />
  </svg>
</template>
