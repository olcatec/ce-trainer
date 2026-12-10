<script setup lang="ts">
/** 画面の下に、操作が受け付けられなかった理由などを数秒出す */
import { ref } from 'vue'

const message = ref('')
let _timer: ReturnType<typeof setTimeout> | undefined

function show(text: string): void {
  message.value = text
  clearTimeout(_timer)
  _timer = setTimeout(() => (message.value = ''), 6000)
}

defineExpose({ show })
</script>

<template>
  <div
    class="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4"
    aria-live="assertive"
  >
    <p
      v-if="message"
      class="pointer-events-auto max-w-xl rounded-xl bg-red-700 px-4 py-3 text-sm text-white shadow-lg"
      role="alert"
      data-testid="error-toast"
    >
      {{ message }}
    </p>
  </div>
</template>
