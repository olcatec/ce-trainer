import type { APIRoute } from 'astro'
import { t } from '@/i18n'
import { SIMULATORS } from '@/simulators'

export const GET: APIRoute = () => {
  const name = t('CE学習シュミレータ')
  const shortcuts = SIMULATORS.flatMap(sim =>
    sim.route && sim.status !== 'planned' ? [{ name: t(sim.title), url: sim.route }] : []
  )
  return new Response(
    JSON.stringify({
      id: '/',
      name,
      short_name: name,
      lang: 'ja',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      background_color: '#ffffff',
      theme_color: '#111a2e',
      icons: [
        { src: '/icons/ce-192.png', sizes: '192x192', type: 'image/png' },
        { src: '/icons/ce-512.png', sizes: '512x512', type: 'image/png' },
        {
          src: '/icons/ce-maskable-512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable'
        }
      ],
      shortcuts: [...shortcuts, { name: t('バーチャル冠動脈'), url: '/cath/explore/' }]
    }),
    { headers: { 'Content-Type': 'application/manifest+json' } }
  )
}
