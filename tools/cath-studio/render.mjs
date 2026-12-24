/**
 * 心カテマスターの動画の書き出し。ヘッドレスのブラウザ(GPU)で `/cath/capture/` を開き、
 * X 線レンダラーで 1 コマずつ描いて、ffmpeg で動画(H.264)とポスター(WebP)にする。
 *
 * いまは手元に書き出すだけ(Cloud Storage への配置と一覧の更新は、症例の形式ができてから)。
 * 使い方は README.md。先にサイトをビルドしてプレビューを動かしておく(既定: http://localhost:9000)
 */
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright'
import { ffmpegVersion, startVideo, videoArgs, writePoster } from './lib/encode.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const { values: options } = parseArgs({
  options: {
    jobs: { type: 'string', default: join(HERE, 'jobs', 'samples.json') },
    out: { type: 'string', default: join(HERE, 'out') },
    base: { type: 'string', default: 'http://localhost:9000' },
    only: { type: 'string' },
    crf: { type: 'string', default: '22' },
    force: { type: 'boolean', default: false },
    'allow-software': { type: 'boolean', default: false }
  }
})

const sha256 = data => createHash('sha256').update(data).digest('hex')
/** キーを並べ替えた JSON(同じ中身なら同じ文字列になる) */
const canonical = value =>
  JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map(key => [key, v[key]])
        )
      : v
  )

const ffmpeg = ffmpegVersion()
if (!ffmpeg) {
  console.error(
    'ffmpeg が見つかりません。PATH に入れるか、環境変数 FFMPEG_PATH で場所を指定してください'
  )
  process.exit(1)
}

const plan = JSON.parse(await readFile(resolve(options.jobs), 'utf8'))
const only = options.only?.split(',')
const jobs = plan.jobs.filter(job => !only || only.includes(job.name))
if (jobs.length === 0) {
  console.error('書き出す動画がありません(--only の名前を確かめてください)')
  process.exit(1)
}
const fps = plan.fps
const frames = Math.round(plan.seconds * fps)
const crf = Number(options.crf)
await mkdir(resolve(options.out), { recursive: true })

const browser = await chromium.launch({
  headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']
})
let failed = false
try {
  const page = await browser.newPage()
  await page.goto(`${options.base}/cath/capture/`)
  await page.waitForFunction(() => window.cathStudio || window.cathStudioError, null, {
    timeout: 30_000
  })
  const info = await page.evaluate(
    () => window.cathStudio?.info ?? { ok: false, reason: window.cathStudioError }
  )
  if (!info.ok) throw new Error(`レンダラーを始められません: ${info.reason}`)
  // GPU が使えないと、ソフトウェアで描くことになる(遅く、見え方がわずかに違う)
  if (/swiftshader/i.test(info.gpu) && !options['allow-software']) {
    throw new Error(
      `GPU が使われていません(${info.gpu})。そのまま描くなら --allow-software を付けてください`
    )
  }
  console.log(`エンジン ${info.engine}・${info.gpu}`)
  console.log(`${ffmpeg}`)

  for (const job of jobs) {
    const base = join(resolve(options.out), job.name)
    const params = await page.evaluate(spec => window.cathStudio.prepare(spec), job)
    const encoder = videoArgs({ fps, crf })
    // 同じ入力(動画の指定・数値・コマ数・エンジン・圧縮の指定)なら、作り直さない
    const inputHash = sha256(canonical({ job, params, fps, frames, engine: info.engine, encoder }))
    if (!options.force && existsSync(`${base}.json`) && existsSync(`${base}.mp4`)) {
      const previous = JSON.parse(await readFile(`${base}.json`, 'utf8'))
      if (previous.inputHash === inputHash) {
        console.log(`${job.name}: 入力が同じなので作り直しません`)
        continue
      }
    }
    const started = Date.now()
    const video = startVideo({ file: `${base}.mp4`, size: info.size, fps, crf })
    const frameHash = createHash('sha256')
    for (let frame = 0; frame < frames; frame++) {
      const encoded = await page.evaluate(
        ([f, rate]) => window.cathStudio.renderFrame(f, rate),
        [frame, fps]
      )
      const pixels = Buffer.from(encoded, 'base64')
      if (pixels.length !== info.size * info.size)
        throw new Error(`コマ ${frame} の大きさが違います`)
      frameHash.update(pixels)
      // 最初のコマは造影前(ネタばれしない)なので、ポスターにする
      if (frame === 0) await writePoster({ file: `${base}.webp`, size: info.size, frame: pixels })
      await video.write(pixels)
    }
    await video.finish()
    const bytes = (await stat(`${base}.mp4`)).size
    const record = {
      name: job.name,
      inputHash,
      job,
      params,
      fps,
      frames,
      size: info.size,
      engine: info.engine,
      gpu: info.gpu,
      // 動画に写っている素材の出典(配るときに表示する)
      credits: info.credits,
      ffmpeg,
      encoder,
      framesSha256: frameHash.digest('hex'),
      videoSha256: sha256(await readFile(`${base}.mp4`)),
      bytes
    }
    await writeFile(`${base}.json`, `${JSON.stringify(record, null, 2)}\n`)
    const seconds = ((Date.now() - started) / 1000).toFixed(1)
    console.log(`${job.name}: ${frames} コマ・${(bytes / 1024).toFixed(0)} KB・${seconds} 秒`)
  }
} catch (error) {
  failed = true
  console.error(error instanceof Error ? error.message : error)
} finally {
  await browser.close()
}
process.exit(failed ? 1 : 0)
