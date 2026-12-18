<script setup lang="ts">
import { mdiGestureTwoTap } from '@mdi/js'
import { onBeforeUnmount, onMounted } from 'vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { hasRotatedWithTwoFingers, restoreRotationHint } from '@/components/cath/rotationHint'
import { useT } from '@/i18n'

const t = useT()
restoreRotationHint()
// 別の画面で回転したあと「戻る」でブラウザのキャッシュから復元したときも確認する。
onMounted(() => window.addEventListener('pageshow', restoreRotationHint))
onBeforeUnmount(() => window.removeEventListener('pageshow', restoreRotationHint))
</script>

<template>
  <p
    v-if="!hasRotatedWithTwoFingers"
    class="pointer-events-none absolute left-1/2 z-10 hidden -translate-x-1/2 items-center gap-1.5 rounded-full bg-slate-900/90 px-3 py-1.5 text-xs font-bold whitespace-nowrap text-white shadow-md ring-1 ring-teal-200/50 max-lg:pointer-coarse:flex"
    data-testid="cath-rotation-hint"
  >
    <SvgIcon :path="mdiGestureTwoTap" :size="18" class="text-teal-200" />
    {{ t('2 本指でなぞって回転') }}
  </p>
</template>
