<script setup lang="ts">
/** 結果の 1 項目の枠: ○・×・対象外の印、題と判定、中身(図) */
import { mdiAlertCircleOutline, mdiCheckCircleOutline, mdiMinusCircleOutline } from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'

defineProps<{
  /** data-testid は pm-result-{id}(前の行と同じ) */
  id: string
  ok: boolean
  neutral: boolean
  title: string
  status: string
}>()
</script>

<template>
  <section
    class="rounded-xl border p-3"
    :class="neutral ? 'border-slate-200' : ok ? 'border-teal-200' : 'border-orange-200'"
    :data-testid="`pm-result-${id}`"
  >
    <p class="flex items-center gap-2">
      <span
        :class="neutral ? 'text-slate-400' : ok ? 'text-teal-600' : 'text-orange-600'"
        :data-ok="neutral ? 'neutral' : String(ok)"
      >
        <SvgIcon
          :path="
            neutral ? mdiMinusCircleOutline : ok ? mdiCheckCircleOutline : mdiAlertCircleOutline
          "
          :size="22"
        />
      </span>
      <span class="font-medium">{{ title }}</span>
      <span
        class="ml-auto rounded-full px-2 py-0.5 text-xs font-bold"
        :class="
          neutral
            ? 'bg-slate-100 text-slate-500'
            : ok
              ? 'bg-teal-50 text-teal-700'
              : 'bg-orange-50 text-orange-700'
        "
        >{{ status }}</span
      >
    </p>
    <div class="mt-1">
      <slot />
    </div>
  </section>
</template>
