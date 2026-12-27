<script setup lang="ts">
/**
 * バーチャルペースメーカプログラマの刺激伝導系の絵(2026-12-19 オーナー決定: SVG の 2D・PC はパネルの列の上・スマホは「心臓」タブの上)。
 * 四腔断面の模式図に、洞結節・房室結節・ヒス束・脚・プルキンエ線維とリードを描き、コアの出来事から興奮の広がりを動かす。
 * 時間割は sim/pacemaker/explore/conduction.ts。描く時刻はコアの刻み(速さ ×2・×4・一時停止に合わせる)
 */
import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { t } from '@/i18n'
import {
  ANCHORS,
  ConductionTimeline,
  type ConductionContext,
  type HeartFrame,
  type MarkAt,
  type PathFrame,
  type PathId
} from '@/sim/pacemaker/explore/conduction'
import type { SimEvent } from '@/sim/pacemaker/types'

const props = defineProps<{
  /** シミュレーションの速さ(0 は一時停止) */
  speed: number
  context: ConductionContext
  /** 縦画面の「心臓」: 波形の下を広く使う */
  tall?: boolean
  /** 図の高さの上限(px)。横画面の右の列の高さに合わせる(渡さなければ画面の高さの割合) */
  maxHeight?: number
}>()

const timeline = new ConductionTimeline(() => props.context)
const frame = shallowRef<HeartFrame>(timeline.frame(0))
const root = ref<HTMLElement | null>(null)

/** 最後に受け取った刻みと、そのときの実時間 */
let _lastTick = 0
let _lastWall = 0
let _raf = 0
/** 次のフレームが来るまで先へ進めてよい長さ(ms。フレームは約 16 ms ごと) */
const _MAX_AHEAD_MS = 40

/** コアのフレームを受け取る(VirtualPacemaker の onFrame から) */
function push(tick: number, events: readonly SimEvent[]): void {
  timeline.push(events)
  _lastTick = tick
  _lastWall = performance.now()
}

function _draw(): void {
  _raf = requestAnimationFrame(_draw)
  // スマホで「プログラマ」を選んでいる間・タブが裏にある間は描かない
  if (document.hidden || !root.value || root.value.offsetParent === null) return
  const ahead = Math.min((performance.now() - _lastWall) * props.speed, _MAX_AHEAD_MS)
  frame.value = timeline.frame(_lastTick + Math.max(0, ahead))
}

onMounted(() => {
  _raf = requestAnimationFrame(_draw)
})
onBeforeUnmount(() => cancelAnimationFrame(_raf))

defineExpose({ push })

/** 伝導路の光っている部分(pathLength=1 の上で、逆向きなら終わりの側から) */
function dash(path: PathFrame): string {
  const p = path.progress
  return path.reverse ? `0 ${1 - p} ${p} 2` : `${p} 2`
}
const pathFrame = (id: PathId) => frame.value.paths[id]

const TIP: Record<MarkAt, { x: number; y: number }> = {
  a: ANCHORS.aLead,
  v: ANCHORS.vLead,
  avn: ANCHORS.avn
}

/** 四腔断面の模式図(viewBox 0 0 320 300。conduction.ts の ANCHORS と合わせる) */
const CHAMBERS = {
  ra: 'M62,40 C40,58 34,104 52,132 C60,140 100,142 150,141 L152,58 C140,44 120,34 102,34 C88,34 72,34 62,40 Z',
  la: 'M162,58 L160,140 C200,141 240,140 262,132 C282,108 284,66 262,48 C240,36 196,38 162,58 Z',
  rv: 'M52,146 L152,146 L204,282 C160,284 112,264 82,234 C56,208 44,176 52,146 Z',
  lv: 'M160,146 C200,146 250,144 274,142 C296,178 294,232 266,262 C248,280 228,290 212,285 Z'
} as const

const PATHS: Record<PathId, string> = {
  internodal: 'M92,46 C100,80 128,110 150,138',
  bachmann: 'M98,44 C130,36 170,38 205,52',
  his: 'M150,138 L160,158',
  rbb: 'M158,156 C164,180 178,215 188,244 C176,238 150,226 118,214',
  lbb: 'M161,154 C182,172 200,200 214,240',
  purkinjeR: 'M188,244 C150,250 100,236 72,200 C60,180 58,160 62,150',
  purkinjeL: 'M214,240 C222,268 240,272 258,250 C282,222 286,180 270,150'
}
const PATH_LIST = Object.entries(PATHS) as [PathId, string][]

const LEAD_A = 'M80,0 C80,28 100,30 116,40 C126,46 132,50 136,56'
const LEAD_V = 'M88,0 C88,40 94,92 114,140 C132,186 160,230 176,254'

const LEGEND = [
  { key: 'wave', label: t('興奮の広がり'), class: 'border-2 border-amber-400' },
  { key: 'refractory', label: t('不応期'), class: 'bg-violet-300' },
  { key: 'path', label: t('刺激伝導系'), class: 'h-1 w-4 rounded bg-yellow-400' },
  { key: 'pace', label: t('刺激'), class: 'bg-yellow-300 ring-2 ring-yellow-500' },
  { key: 'sense', label: t('感知'), class: 'border-2 border-cyan-500' }
] as const
</script>

<template>
  <div ref="root" data-testid="vpm-conduction">
    <svg
      viewBox="0 0 320 300"
      :class="[
        'mx-auto block h-auto w-full',
        maxHeight ? '' : tall ? 'max-h-[44svh]' : 'max-h-[30svh] lg:max-h-64'
      ]"
      :style="maxHeight ? { maxHeight: `${maxHeight}px` } : undefined"
      role="img"
      :aria-label="t('刺激伝導系を興奮が伝わる様子の図')"
    >
      <defs>
        <clipPath id="vpm-clip-atria">
          <path :d="CHAMBERS.ra" />
          <path :d="CHAMBERS.la" />
        </clipPath>
        <clipPath id="vpm-clip-ventricles">
          <path :d="CHAMBERS.rv" />
          <path :d="CHAMBERS.lv" />
        </clipPath>
        <filter id="vpm-glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="2.2" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      <!-- 上大静脈(リードが入る道の目印) -->
      <path d="M72,0 L72,42 C80,36 92,34 100,34 L100,0 Z" fill="#c7d2fe" />

      <!-- 心房・心室の筋 -->
      <path
        v-for="(d, key) in CHAMBERS"
        :key="key"
        :d="d"
        fill="#fbe4e1"
        stroke="#e7b3ac"
        stroke-width="1.5"
      />

      <!-- 興奮の広がりと不応期 -->
      <g clip-path="url(#vpm-clip-atria)">
        <template v-for="(front, index) in frame.fronts" :key="`a-${index}`">
          <circle
            v-if="front.region === 'atria'"
            :cx="front.cx"
            :cy="front.cy"
            :r="front.r"
            fill="#c4b5fd"
            :fill-opacity="0.55 * front.fill"
            stroke="#f59e0b"
            stroke-width="9"
            :stroke-opacity="front.ring"
          />
        </template>
        <circle
          v-for="(wavelet, index) in frame.wavelets"
          :key="`f-${index}`"
          :cx="wavelet.cx"
          :cy="wavelet.cy"
          :r="wavelet.r"
          fill="none"
          stroke="#f59e0b"
          stroke-width="4"
          :stroke-opacity="wavelet.opacity"
        />
      </g>
      <g clip-path="url(#vpm-clip-ventricles)">
        <template v-for="(front, index) in frame.fronts" :key="`v-${index}`">
          <circle
            v-if="front.region === 'ventricles'"
            :cx="front.cx"
            :cy="front.cy"
            :r="front.r"
            fill="#c4b5fd"
            :fill-opacity="0.55 * front.fill"
            stroke="#f59e0b"
            stroke-width="10"
            :stroke-opacity="front.ring"
          />
        </template>
      </g>

      <!-- 刺激伝導系 -->
      <g fill="none" stroke-linecap="round">
        <path
          v-for="[id, d] in PATH_LIST"
          :key="`base-${id}`"
          :d="d"
          stroke="#d6a49d"
          stroke-width="2.5"
        />
        <path
          v-for="[id, d] in PATH_LIST"
          :key="`lit-${id}`"
          :d="d"
          pathLength="1"
          stroke="#facc15"
          stroke-width="4.5"
          :stroke-dasharray="dash(pathFrame(id))"
          :stroke-opacity="pathFrame(id).opacity"
          filter="url(#vpm-glow)"
          :data-testid="`vpm-path-${id}`"
        />
      </g>
      <ellipse
        :cx="ANCHORS.sa.x"
        :cy="ANCHORS.sa.y"
        rx="9"
        ry="6"
        fill="#e8c3bd"
        stroke="#b9817a"
      />
      <ellipse
        :cx="ANCHORS.sa.x"
        :cy="ANCHORS.sa.y"
        rx="9"
        ry="6"
        fill="#facc15"
        :fill-opacity="frame.nodes.sa"
        filter="url(#vpm-glow)"
      />
      <ellipse
        :cx="ANCHORS.avn.x"
        :cy="ANCHORS.avn.y"
        rx="8"
        ry="5"
        fill="#e8c3bd"
        stroke="#b9817a"
      />
      <ellipse
        :cx="ANCHORS.avn.x"
        :cy="ANCHORS.avn.y"
        rx="8"
        ry="5"
        fill="#facc15"
        :fill-opacity="frame.nodes.avn"
        filter="url(#vpm-glow)"
        data-testid="vpm-avn"
      />

      <!-- リード -->
      <g fill="none" stroke="#475569" stroke-width="3" stroke-linecap="round">
        <path :d="LEAD_A" />
        <path :d="LEAD_V" />
      </g>
      <circle :cx="ANCHORS.aLead.x" :cy="ANCHORS.aLead.y" r="4" fill="#334155" />
      <circle :cx="ANCHORS.vLead.x" :cy="ANCHORS.vLead.y" r="4" fill="#334155" />

      <!-- リードの刺激・感知と、捕捉なし・不応期・ブロックの印 -->
      <template v-for="(mark, index) in frame.marks" :key="`m-${index}`">
        <circle
          v-if="mark.kind === 'pace'"
          :cx="TIP[mark.at].x"
          :cy="TIP[mark.at].y"
          :r="5 + mark.age * 12"
          fill="#fde047"
          :fill-opacity="1 - mark.age"
          stroke="#eab308"
          stroke-width="2"
          :stroke-opacity="1 - mark.age"
        />
        <circle
          v-else-if="mark.kind === 'sense' || mark.kind === 'senseRefractory'"
          :cx="TIP[mark.at].x"
          :cy="TIP[mark.at].y"
          :r="7 + mark.age * 10"
          fill="none"
          :stroke="mark.kind === 'sense' ? '#06b6d4' : '#94a3b8'"
          stroke-width="2.5"
          :stroke-opacity="1 - mark.age"
        />
        <g v-else :opacity="mark.age < 0.8 ? 1 : (1 - mark.age) * 5">
          <path
            v-if="mark.kind === 'block'"
            :d="`M${TIP.avn.x - 7},${TIP.avn.y - 7} l14,14 m0,-14 l-14,14`"
            stroke="#e11d48"
            stroke-width="3"
            stroke-linecap="round"
          />
          <text
            :x="TIP[mark.at].x + 12"
            :y="TIP[mark.at].y + (mark.at === 'v' ? 18 : 4)"
            text-anchor="start"
            font-size="12"
            font-weight="700"
            :fill="mark.kind === 'refractory' ? '#c2410c' : '#e11d48'"
            paint-order="stroke"
            stroke="#ffffff"
            stroke-width="3"
            :data-testid="`vpm-mark-${mark.kind}`"
          >
            {{
              mark.kind === 'block'
                ? t('ブロック')
                : mark.kind === 'noCapture'
                  ? t('捕捉なし')
                  : t('不応期')
            }}
          </text>
        </g>
      </template>

      <!-- 名前 -->
      <g font-size="10" fill="#64748b">
        <text x="56" y="100">{{ t('右房') }}</text>
        <text x="222" y="100">{{ t('左房') }}</text>
        <text x="80" y="196">{{ t('右室') }}</text>
        <text x="236" y="206">{{ t('左室') }}</text>
        <text x="104" y="30">{{ t('洞結節') }}</text>
        <text x="146" y="128" text-anchor="end">{{ t('房室結節') }}</text>
        <text x="142" y="70" text-anchor="end" font-weight="700" fill="#334155">A</text>
        <text x="164" y="262" text-anchor="end" font-weight="700" fill="#334155">V</text>
      </g>
    </svg>
    <ul class="mt-1 flex flex-wrap justify-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
      <li v-for="item in LEGEND" :key="item.key" class="flex items-center gap-1">
        <span
          :class="['inline-block', item.key === 'path' ? '' : 'size-3 rounded-full', item.class]"
        />
        {{ item.label }}
      </li>
    </ul>
  </div>
</template>
