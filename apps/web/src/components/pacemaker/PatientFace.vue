<script setup lang="ts">
/**
 * 患者の顔(SVG のグラデーションで陰影を付けた CG)。活動(0: 安静・1: 歩行・2: 速歩)で表情が変わる:
 * 歩行で頬が赤らみ口が開き、速歩では息が上がって汗が出る。style 属性は使わない(CSP)
 */
import { computed } from 'vue'
import { useT } from '@/i18n'

const props = defineProps<{ level: number }>()
const t = useT()

const flush = computed(() => [0, 0.35, 0.7][props.level] ?? 0)
const mouth = computed(
  () =>
    [
      'M84 156 Q100 166 116 156',
      'M86 154 Q100 166 114 154 Q100 160 86 154',
      'M86 152 Q100 172 114 152 Q100 158 86 152'
    ][props.level] ?? 'M84 156 Q100 166 116 156'
)
const brow = computed(() => [0, -2, -5][props.level] ?? 0)
</script>

<template>
  <svg viewBox="0 0 200 220" role="img" :aria-label="t('患者の顔')">
    <defs>
      <radialGradient id="pf-skin" cx="45%" cy="38%" r="70%">
        <stop offset="0%" stop-color="#f6d6bf" />
        <stop offset="65%" stop-color="#e8b796" />
        <stop offset="100%" stop-color="#c98f6c" />
      </radialGradient>
      <radialGradient id="pf-cheek" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#e5534b" stop-opacity="0.75" />
        <stop offset="100%" stop-color="#e5534b" stop-opacity="0" />
      </radialGradient>
      <linearGradient id="pf-hair" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#e6e8ec" />
        <stop offset="100%" stop-color="#a9afb9" />
      </linearGradient>
      <linearGradient id="pf-gown" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#7fb7d8" />
        <stop offset="100%" stop-color="#4f88ad" />
      </linearGradient>
      <radialGradient id="pf-bg" cx="50%" cy="40%" r="65%">
        <stop offset="0%" stop-color="#26354f" />
        <stop offset="100%" stop-color="#111a2e" />
      </radialGradient>
      <linearGradient id="pf-sweat" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#e0f2fe" />
        <stop offset="100%" stop-color="#7dd3fc" />
      </linearGradient>
    </defs>
    <rect width="200" height="220" rx="24" fill="url(#pf-bg)" />
    <!-- 肩と病衣 -->
    <path d="M28 220 Q34 178 76 170 L124 170 Q166 178 172 220 Z" fill="url(#pf-gown)" />
    <path d="M84 170 L100 192 L116 170" fill="none" stroke="#3d6f90" stroke-width="3" />
    <!-- 首 -->
    <path d="M84 150 L84 176 Q100 184 116 176 L116 150 Z" fill="#d9a583" />
    <!-- 耳 -->
    <ellipse cx="50" cy="114" rx="10" ry="16" fill="#e2ab89" />
    <ellipse cx="150" cy="114" rx="10" ry="16" fill="#e2ab89" />
    <!-- 顔 -->
    <ellipse cx="100" cy="112" rx="50" ry="60" fill="url(#pf-skin)" />
    <!-- 髪(白髪まじり) -->
    <path
      d="M50 102 Q48 52 100 48 Q152 52 150 102 Q146 76 128 70 Q104 82 72 70 Q54 78 50 102 Z"
      fill="url(#pf-hair)"
    />
    <!-- しわ -->
    <path d="M78 82 Q100 78 122 82" fill="none" stroke="#c48a69" stroke-width="1.5" opacity="0.6" />
    <!-- 眉 -->
    <g :transform="`translate(0 ${brow})`">
      <path
        d="M70 94 Q80 88 90 93"
        fill="none"
        stroke="#8d939c"
        stroke-width="4"
        stroke-linecap="round"
      />
      <path
        d="M110 93 Q120 88 130 94"
        fill="none"
        stroke="#8d939c"
        stroke-width="4"
        stroke-linecap="round"
      />
    </g>
    <!-- 目 -->
    <ellipse cx="80" cy="108" rx="7" ry="5" fill="#fff" />
    <ellipse cx="120" cy="108" rx="7" ry="5" fill="#fff" />
    <circle cx="80" cy="108" r="3.6" fill="#3b2f2a" />
    <circle cx="120" cy="108" r="3.6" fill="#3b2f2a" />
    <circle cx="81.2" cy="106.8" r="1.1" fill="#fff" />
    <circle cx="121.2" cy="106.8" r="1.1" fill="#fff" />
    <path d="M72 104 Q80 100 88 104" fill="none" stroke="#b9805f" stroke-width="1.5" />
    <path d="M112 104 Q120 100 128 104" fill="none" stroke="#b9805f" stroke-width="1.5" />
    <!-- 鼻 -->
    <path
      d="M100 112 Q96 128 92 134 Q100 138 108 134"
      fill="none"
      stroke="#c48a69"
      stroke-width="2.5"
      stroke-linecap="round"
    />
    <!-- 頬の赤み(活動で濃くなる) -->
    <ellipse cx="72" cy="132" rx="15" ry="10" fill="url(#pf-cheek)" :opacity="flush" />
    <ellipse cx="128" cy="132" rx="15" ry="10" fill="url(#pf-cheek)" :opacity="flush" />
    <!-- 口 -->
    <path :d="mouth" fill="#8f3b3b" stroke="#7a3030" stroke-width="2.5" stroke-linecap="round" />
    <!-- 汗(速歩) -->
    <g v-if="level >= 2">
      <path d="M58 86 Q52 98 58 102 Q64 98 58 86 Z" fill="url(#pf-sweat)" />
      <path d="M144 120 Q139 130 144 134 Q149 130 144 120 Z" fill="url(#pf-sweat)" />
    </g>
    <!-- 息(歩行・速歩) -->
    <g
      v-if="level >= 1"
      fill="none"
      stroke="#cbd5e1"
      stroke-width="2.5"
      stroke-linecap="round"
      opacity="0.7"
    >
      <path d="M122 168 q8 -4 16 0" />
      <path v-if="level >= 2" d="M128 178 q8 -4 16 0" />
    </g>
  </svg>
</template>
