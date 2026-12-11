<script setup lang="ts">
/**
 * 模式図: 心臓(4 つの部屋・刺激伝導系)とリード・本体に、問題の場所を番号と絵で示す(自前の SVG)。
 * 文は下に番号順で並べる(図の中に長い文を置かない)
 */
import { useId } from 'vue'
import { useT, type MessageKey } from '@/i18n'
import type { SchematicKind, SchematicMark, SchematicSite } from '@/sim/pacemaker/figures'

const props = defineProps<{
  marks: SchematicMark[]
  /** 心房リードがあるか */
  atrialLead: boolean
}>()

const t = useT()
/** 矢印の印の ID(ページの中のほかの SVG と重ならないように) */
const arrowId = `arrow-${useId()}`

/** 場所の座標(viewBox 320×240) */
const SITE: Record<SchematicSite, { x: number; y: number }> = {
  sa_node: { x: 124, y: 78 },
  av_node: { x: 164, y: 134 },
  atria: { x: 140, y: 104 },
  ventricles: { x: 178, y: 186 },
  ra_tip: { x: 140, y: 92 },
  rv_tip: { x: 176, y: 214 },
  ra_lead: { x: 98, y: 70 },
  rv_lead: { x: 118, y: 150 },
  generator: { x: 46, y: 36 }
}

/** 印の種類の名前(下の文の頭に出す) */
const KIND_LABEL: Record<SchematicKind, MessageKey | ''> = {
  block: '伝導の途絶',
  stop: '停止',
  fibrillation: '細動',
  no_capture: '捕捉しない',
  fracture: '断線',
  insulation: '絶縁不良',
  undersense: '感知しない',
  oversense: '余分に感知',
  battery: '電池',
  retrograde: '逆行性の伝導',
  info: ''
}

const _at = (mark: SchematicMark) => SITE[mark.site]
/** 番号の位置。同じ場所の印が重なるときは、2 つ目から右へずらす */
const _badge = (index: number) => {
  const mark = props.marks[index]!
  const before = props.marks.slice(0, index).filter(other => other.site === mark.site).length
  return { x: _at(mark).x + 14 + before * 22, y: _at(mark).y - 14 }
}
</script>

<template>
  <figure class="rounded-xl border border-slate-200 bg-white p-3">
    <figcaption class="text-sm font-bold text-slate-800">{{ t('どこで起きているか') }}</figcaption>
    <svg
      viewBox="0 0 320 240"
      class="mx-auto mt-1 w-full max-w-md"
      role="img"
      :aria-label="marks.map((mark, index) => `${index + 1}. ${mark.text}`).join(' ')"
    >
      <!-- 本体 -->
      <rect x="22" y="22" width="48" height="30" rx="8" class="fill-slate-200 stroke-slate-400" />
      <text x="46" y="41" text-anchor="middle" class="fill-slate-600 text-[9px]">
        {{ t('本体') }}
      </text>
      <!-- 心臓(右房・左房・右室・左室) -->
      <path
        d="M104 96 C104 70 132 62 152 76 C160 66 196 62 204 88 C212 112 200 124 188 130 L156 132 C140 132 104 124 104 96Z"
        class="fill-rose-50 stroke-rose-300"
        stroke-width="1.5"
      />
      <path
        d="M112 136 C118 132 230 128 236 140 C246 178 214 222 182 230 C150 222 112 182 112 136Z"
        class="fill-rose-100 stroke-rose-300"
        stroke-width="1.5"
      />
      <line x1="170" y1="78" x2="168" y2="130" class="stroke-rose-300" />
      <line x1="178" y1="136" x2="182" y2="226" class="stroke-rose-300" />
      <text x="126" y="118" class="fill-rose-400 text-[9px]">{{ t('右房') }}</text>
      <text x="182" y="106" class="fill-rose-400 text-[9px]">{{ t('左房') }}</text>
      <text x="132" y="176" class="fill-rose-400 text-[9px]">{{ t('右室') }}</text>
      <text x="196" y="176" class="fill-rose-400 text-[9px]">{{ t('左室') }}</text>
      <!-- 刺激伝導系(洞結節・房室結節) -->
      <circle cx="124" cy="78" r="4" class="fill-amber-400" />
      <circle cx="164" cy="134" r="4" class="fill-amber-400" />
      <!-- リード -->
      <path
        v-if="atrialLead"
        d="M68 40 C96 44 112 60 120 74 C128 86 134 90 140 92"
        fill="none"
        stroke-width="3"
        class="stroke-teal-600"
      />
      <path
        d="M68 46 C96 70 110 110 118 150 C126 186 150 208 176 214"
        fill="none"
        stroke-width="3"
        class="stroke-teal-600"
      />
      <!-- 印(番号と、種類の絵) -->
      <g v-for="(mark, index) in props.marks" :key="index">
        <path
          v-if="mark.kind === 'retrograde'"
          :d="`M${SITE.ventricles.x} ${SITE.ventricles.y} C 230 160 210 110 ${SITE.atria.x + 20} ${SITE.atria.y - 10}`"
          fill="none"
          stroke-width="2"
          stroke-dasharray="5 3"
          class="stroke-orange-600"
          :marker-end="`url(#${arrowId})`"
        />
        <path
          v-if="mark.kind === 'fibrillation'"
          d="M112 98 q4 -6 8 0 t8 0 t8 0 t8 0 t8 0 t8 0 t8 0 t8 0 t8 0"
          fill="none"
          stroke-width="1.5"
          class="stroke-orange-600"
        />
        <g v-if="mark.kind === 'fracture'" :transform="`translate(${_at(mark).x} ${_at(mark).y})`">
          <path
            d="M-8 -6 L-2 0 L-6 2 L2 8"
            fill="none"
            stroke-width="2.5"
            class="stroke-orange-600"
          />
        </g>
        <rect
          v-if="mark.kind === 'insulation'"
          :x="_at(mark).x - 9"
          :y="_at(mark).y - 5"
          width="18"
          height="10"
          rx="3"
          fill="none"
          stroke-dasharray="2 2"
          stroke-width="2"
          class="stroke-orange-600"
        />
        <circle
          v-if="
            mark.kind === 'undersense' || mark.kind === 'oversense' || mark.kind === 'no_capture'
          "
          :cx="_at(mark).x"
          :cy="_at(mark).y"
          r="10"
          fill="none"
          stroke-width="2"
          :stroke-dasharray="mark.kind === 'undersense' ? '3 3' : undefined"
          class="stroke-orange-600"
        />
        <path
          v-if="mark.kind === 'no_capture' || mark.kind === 'stop'"
          :d="`M${_at(mark).x - 5} ${_at(mark).y - 5} l10 10 m0 -10 l-10 10`"
          stroke-width="2.5"
          class="stroke-orange-600"
        />
        <line
          v-if="mark.kind === 'block'"
          :x1="_at(mark).x - 10"
          :y1="_at(mark).y + 6"
          :x2="_at(mark).x + 10"
          :y2="_at(mark).y + 6"
          stroke-width="3"
          class="stroke-orange-600"
        />
        <g :transform="`translate(${_badge(index).x} ${_badge(index).y})`">
          <circle r="9" class="fill-orange-600" />
          <text y="3.5" text-anchor="middle" class="fill-white text-[10px] font-bold">
            {{ index + 1 }}
          </text>
        </g>
      </g>
      <defs>
        <marker
          :id="arrowId"
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M0 0 L10 5 L0 10 z" class="fill-orange-600" />
        </marker>
      </defs>
    </svg>
    <ol class="mt-2 space-y-1">
      <li
        v-for="(mark, index) in props.marks"
        :key="index"
        class="flex items-start gap-2 text-sm text-slate-700"
      >
        <span
          class="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-orange-600 text-[11px] font-bold text-white"
          >{{ index + 1 }}</span
        >
        <span
          ><span v-if="KIND_LABEL[mark.kind]" class="font-bold text-orange-700"
            >{{ t(KIND_LABEL[mark.kind] as MessageKey) }}: </span
          >{{ mark.text }}</span
        >
      </li>
    </ol>
  </figure>
</template>
