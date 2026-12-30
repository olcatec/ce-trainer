import sitemap from '@astrojs/sitemap'
import vue from '@astrojs/vue'
import tailwindcss from '@tailwindcss/vite'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { defineConfig } from 'astro/config'
import { DEVICES } from './src/sim/cleaning/devices'
import { offlineLearning } from './src/pwa/build'

/** 本番の URL。canonical・OGP・サイトマップの基点 */
export const SITE_URL = 'https://apps.clinicalengineer.jp'

/** 本番のビルドか(人工呼吸器マスターは監修が済むまで本番に出さない。src/simulators.ts の VENTILATOR_OPEN と同じ判定) */
const PRODUCTION = process.env.PUBLIC_DEPLOY_ENV === 'production'

/** 監修の前の sim(scenarios/unreviewed.json の 1 か所) */
const UNREVIEWED: string[] = JSON.parse(
  readFileSync(new URL('../../scenarios/unreviewed.json', import.meta.url), 'utf8')
).sims

/**
 * 本番の監修前の機能と、素材を用意していない機器清拭マスターのコードを除外する。
 * ページは本番ではトップへ移す(VENTILATOR_OPEN)が、Astro はページが描かれなくても島(client:only)と
 * ページのスクリプトを束ねるので、遊ぶ画面・試作・確かめのページのスクリプト・点の計算を空のモジュールに差し替える
 * (Worker と sim_ventilator_bg.wasm も、遊ぶ画面からしか読まれないので出なくなる)。監修が済んだら unreviewed.json から外す
 */
const HIDE_VENTILATOR = PRODUCTION && UNREVIEWED.includes('ventilator')
const _HIDDEN_MODULES: [RegExp, string][] = []
// 自由学習の試作だけは、人工呼吸器マスター公開後も本番の配布に含めない。
if (PRODUCTION)
  _HIDDEN_MODULES.push([
    /\/components\/ventilator\/explore\/VirtualVentilator\.vue$/,
    'export default {}'
  ])
if (HIDE_VENTILATOR)
  _HIDDEN_MODULES.push(
    [/\/components\/ventilator\/(VentilatorPlay|spike\/VentSpike)\.vue$/, 'export default {}'],
    [/\/sim\/ventilator\/gamification\.ts$/, 'export const ventilatorGamification = undefined'],
    [/\/pages\/dev\/(monitor|chest-xray)\.astro\?astro&type=script/, 'export {}']
  )
// MANAMEDの素材は公開リポジトリに含めない。部分的な取り込みや余分なCGの配布を防ぐ。
const _models = new URL('./src/sim/cleaning/models/', import.meta.url)
const _files = existsSync(_models)
  ? readdirSync(_models).filter(file => /\.(glb|webp)$/.test(file) || file === 'surfaces.json')
  : []
const _mobile = new URL('mobile/', _models)
if (existsSync(_mobile)) {
  _files.push(
    ...readdirSync(_mobile)
      .filter(file => file.endsWith('.glb'))
      .map(file => 'mobile/' + file)
  )
}
if (_files.length) {
  const expected = new Set([
    'surfaces.json',
    ...DEVICES.flatMap(id => [
      id + '.glb',
      'mobile/mobile-' + id + '.glb',
      (id === 'patient-monitor' ? 'preview' : id) + '.webp'
    ])
  ])
  for (const file of _files)
    if (!expected.delete(file)) throw new Error('清拭用の配布対象外のファイルです ' + file)
  if (expected.size) throw new Error('清拭用の素材が不足しています ' + [...expected].join(', '))
} else
  _HIDDEN_MODULES.push(
    [/\/components\/cleaning\/CleaningStart\.vue$/, 'export default {}'],
    [/\/sim\/cleaning\/assets\.ts$/, 'export const cleaningAssets = {}'],
    [/\/sim\/cleaning\/surfaceData\.ts$/, 'export const surfaceSource = undefined']
  )

function hideUnreleasedModules() {
  const prefix = '\0hidden-unreviewed:'
  return {
    name: 'hide-unreleased-modules',
    enforce: 'pre' as const,
    async resolveId(
      this: {
        resolve: (
          source: string,
          importer?: string,
          options?: object
        ) => Promise<{ id: string } | null>
      },
      source: string,
      importer: string | undefined,
      options: object
    ) {
      if (!_HIDDEN_MODULES.length || source.startsWith(prefix)) return null
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true })
      const id = resolved?.id.replaceAll('\\', '/')
      if (!id) return null
      const index = _HIDDEN_MODULES.findIndex(([pattern]) => pattern.test(id))
      return index < 0 ? null : `${prefix}${index}`
    },
    load(id: string) {
      if (!id.startsWith(prefix)) return null
      return _HIDDEN_MODULES[Number(id.slice(prefix.length))]?.[1] ?? null
    }
  }
}

export default defineConfig({
  site: SITE_URL,
  trailingSlash: 'always',
  build: { format: 'directory' },
  integrations: [
    vue(),
    offlineLearning(),
    // 症例を遊ぶページ(/pacemaker/pm-001/・/pacemaker/random/)と、心カテマスターの症例を遊ぶページ(/cath/ca-001/・/cath/random/)と開発用のページ(/cath/spike/・/cath/lab/・/cath/capture/・/ventilator/spike/・/dev/monitor/・/dev/chest-xray/)は検索に載せない
    // 人工呼吸器マスターは症例を遊ぶページ(/ventilator/vt-001/・/ventilator/vd-001/・/ventilator/random/)を載せず、監修の前の間(scenarios/unreviewed.json)は本番のビルドで /ventilator/ の下を全部載せない
    sitemap({
      filter: page =>
        !/\/pacemaker\/(pm-\d+|random)\/$/.test(page) &&
        !/\/(mypage|auth\/callback|cleaning)\/$/.test(page) &&
        !/\/cath\/(spike|lab|capture|random|ca-\d+)\/$/.test(page) &&
        !/\/dev\/(monitor|chest-xray)\/$/.test(page) &&
        !/\/ventilator\/(spike|explore|random|v[td]-\d+)\/$/.test(page) &&
        !(HIDE_VENTILATOR && /\/ventilator\//.test(page))
    })
  ],
  // CSP はページの meta に出す(インラインのスクリプトのハッシュを Astro が入れる)。GA4 の宛先は Google の案内どおり
  security: {
    csp: {
      directives: [
        "default-src 'self'",
        "img-src 'self' data: blob: https://*.google-analytics.com https://*.googletagmanager.com https://www.gstatic.com/recaptcha/",
        "font-src 'self' data:",
        "worker-src 'self' blob:",
        // Firestore(お問い合わせ・アンケート・記録)・App Check・reCAPTCHA Enterprise・GA4
        // ログイン: Firebase Auth(identitytoolkit・securetoken)と MANAMED ID の token(本番・テスト系)
        "connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://manamed.jp https://manamed-test-user.web.app https://firestore.googleapis.com https://asia-northeast1-ce-trainer-prod.cloudfunctions.net https://asia-northeast1-ce-trainer-dev-6e2b8.cloudfunctions.net https://content-firebaseappcheck.googleapis.com https://www.google.com/recaptcha/ https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com",
        // reCAPTCHA の見えない iframe
        'frame-src https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/',
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'"
      ],
      scriptDirective: {
        // WebAssembly のコンパイル・GA4 の gtag.js。eval は許さない(PixiJS は pixi.js/unsafe-eval で eval なし)
        resources: [
          "'self'",
          "'wasm-unsafe-eval'",
          'https://*.googletagmanager.com',
          'https://www.google.com/recaptcha/',
          'https://www.gstatic.com/recaptcha/'
        ]
      }
    }
  },
  vite: {
    plugins: [tailwindcss(), hideUnreleasedModules()],
    worker: { format: 'es' }
  },
  server: { port: 9000 }
})
