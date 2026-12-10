<script setup lang="ts">
/** Material Design Icons(@mdi/js)のパスを描く。色は文字の色(currentColor) */
withDefaults(defineProps<{ path: string; size?: number; label?: string }>(), { size: 24 })
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="currentColor"
    :role="label ? 'img' : undefined"
    :aria-label="label"
    :aria-hidden="label ? undefined : 'true'"
    class="shrink-0"
  >
    <path :d="path" />
  </svg>
</template>
