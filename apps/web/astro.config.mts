import sitemap from '@astrojs/sitemap'
import vue from '@astrojs/vue'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'astro/config'

/** 本番の URL。canonical・OGP・サイトマップの基点 */
export const SITE_URL = 'https://apps.clinicalengineer.jp'

export default defineConfig({
  site: SITE_URL,
  trailingSlash: 'always',
  build: { format: 'directory' },
  integrations: [
    vue(),
    // 症例を遊ぶページ(/pacemaker/pm-001/・/pacemaker/random/)と、心カテマスターの症例を遊ぶページ(/cath/ca-001/・/cath/random/)と開発用のページ(/cath/spike/・/cath/lab/・/cath/capture/・/ventilator/spike/)は検索に載せない
    sitemap({
      filter: page =>
        !/\/pacemaker\/(pm-\d+|random)\/$/.test(page) &&
        !/\/(records|auth\/callback)\/$/.test(page) &&
        !/\/cath\/(spike|lab|capture|random|ca-\d+)\/$/.test(page) &&
        !/\/ventilator\/spike\/$/.test(page)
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
        "connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://manamed.jp https://manamed-test-user.web.app https://firestore.googleapis.com https://content-firebaseappcheck.googleapis.com https://www.google.com/recaptcha/ https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com",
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
    plugins: [tailwindcss()],
    worker: { format: 'es' }
  },
  server: { port: 9000 }
})
