import { defineConfig } from '#q-app'

export default defineConfig(() => ({
  boot: ['i18n'],
  css: ['app.css'],
  // アイコンは SVG で読む(Web フォントは読まない)
  extras: [],
  build: {
    target: {
      browser: ['es2022', 'firefox115', 'chrome115', 'safari16'],
      node: 'node22'
    },
    typescript: { strict: true, vueShim: true },
    vueRouterMode: 'history' as const,
    vitePlugins: [['@tailwindcss/vite', {}]]
  },
  devServer: { open: false, port: 9000 },
  framework: {
    config: {},
    lang: 'ja',
    iconSet: 'svg-mdi-v7',
    plugins: ['Notify', 'Dialog', 'Meta']
  }
}))
