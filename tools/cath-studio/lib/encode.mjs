/** ffmpeg での動画とポスターの書き出し(生のグレー 8 ビットのコマを標準入力から渡す) */
import { spawn, spawnSync } from 'node:child_process'

/** 使う ffmpeg(環境変数 FFMPEG_PATH で差し替えられる) */
export const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg'

/** ffmpeg の版(1 行目)。見つからなければ null */
export function ffmpegVersion() {
  const result = spawnSync(FFMPEG, ['-version'], { encoding: 'utf8' })
  if (result.status !== 0) return null
  return result.stdout.split('\n')[0].trim()
}

/** 動画の圧縮の指定(一覧に記録して、同じ入力なら作り直さない) */
export function videoArgs({ fps, crf }) {
  return [
    '-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), '-tune', 'grain',
    // 1 秒ごとにキーフレーム(途中からの再生・コマ送りのため)
    '-g', String(fps),
    '-pix_fmt', 'yuv420p',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-movflags', '+faststart', '-an'
  ] // prettier-ignore
}

function _run(args) {
  const child = spawn(FFMPEG, ['-y', '-loglevel', 'error', ...args])
  let stderr = ''
  child.stderr.on('data', chunk => (stderr += chunk))
  const done = new Promise((resolve, reject) => {
    child.on('error', reject)
    child.on('close', code =>
      code === 0 ? resolve() : reject(new Error(`ffmpeg が失敗しました(${code}): ${stderr.trim()}`))
    )
  })
  return { child, done }
}

/** 動画の書き出しを始める。write(コマ) で 1 コマずつ渡し、finish() で閉じる */
export function startVideo({ file, size, fps, crf }) {
  const { child, done } = _run([
    '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${size}x${size}`, '-framerate', String(fps), '-i', '-',
    ...videoArgs({ fps, crf }),
    file
  ]) // prettier-ignore
  return {
    async write(frame) {
      if (!child.stdin.write(frame))
        await new Promise(resolve => child.stdin.once('drain', resolve))
    },
    async finish() {
      child.stdin.end()
      await done
    }
  }
}

/** 1 コマを画像(WebP)にする(動画のポスター) */
export async function writePoster({ file, size, frame }) {
  const { child, done } = _run([
    '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${size}x${size}`, '-i', '-',
    '-frames:v', '1', '-c:v', 'libwebp', '-quality', '82',
    file
  ]) // prettier-ignore
  child.stdin.end(frame)
  await done
}
