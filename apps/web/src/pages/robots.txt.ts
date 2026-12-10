import type { APIRoute } from 'astro'

/** 本番だけ検索エンジンに許す。テスト系・手元のビルドはすべて断る */
export const GET: APIRoute = ({ site }) => {
  const body =
    import.meta.env.PUBLIC_DEPLOY_ENV === 'production'
      ? `User-agent: *\nAllow: /\n\nSitemap: ${new URL('/sitemap-index.xml', site).href}\n`
      : 'User-agent: *\nDisallow: /\n'
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
}
