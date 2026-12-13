/** PC の 2 列の配置にする幅か(1024 px 以上。docs/specs/ventilator-screen.md「配置」)。窓の大きさが変わると追う */
import { onBeforeUnmount, onMounted, ref } from 'vue'

const _QUERY = '(min-width: 1024px)'

export function useWideLayout() {
  const wide = ref(false)
  let _media: MediaQueryList | null = null
  const _update = () => (wide.value = _media?.matches ?? false)

  onMounted(() => {
    _media = matchMedia(_QUERY)
    _update()
    _media.addEventListener('change', _update)
  })
  onBeforeUnmount(() => _media?.removeEventListener('change', _update))

  return wide
}
