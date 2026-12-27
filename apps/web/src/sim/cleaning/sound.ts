import type { Stain } from '@/sim/cleaning/soil'

// 汚れごとに帯域と音の減衰を変える。左から開始周波数、終了周波数、長さ（秒）、共鳴。
const _textures = {
  print: [2150, 970, 0.098, 0.55],
  oil: [940, 510, 0.15, 1.4],
  liquid: [780, 1910, 0.125, 3.5],
  dry: [3240, 2250, 0.118, 1.2],
  blood: [1280, 630, 0.14, 2.1]
} as const

export function strokeSound(stain: Stain, tool: number) {
  const [start, end, length, q] = _textures[stain]
  const pitch = [1, 0.71, 1.35, 0.89, 0.68, 1.17][tool] ?? 1
  return {
    start: start * pitch,
    end: end * pitch,
    length: length / pitch,
    q,
    gain: tool === 1 ? 0.055 : tool === 2 ? 0.035 : 0.043
  }
}

function _cloth(audio: AudioContext) {
  const length = Math.floor(audio.sampleRate * 0.23)
  const noise = audio.createBuffer(1, length, audio.sampleRate)
  const data = noise.getChannelData(0)
  for (let i = 0; i < length; i++) data[i] = Math.sin(i * i * 4.32)
  return noise
}

export function makeSound() {
  let audio: AudioContext | undefined, noise: AudioBuffer | undefined
  let last = -Infinity,
    stroke = 0
  function play(
    event: 'wipe' | 'panel' | 'finish' | 'perfect' | 'result',
    stain: Stain = 'print',
    tool = 0,
    streak = 0
  ) {
    if (!window.AudioContext) return
    audio ??= new AudioContext()
    if (audio.state === 'suspended') void audio.resume()
    const now = audio.currentTime
    if (event === 'wipe' && now - last < 0.075) return
    last = now
    if (event !== 'wipe') {
      const notes =
        event === 'result'
          ? [523, 659, 784, 1047, 1319, 1568, 2093]
          : event === 'perfect'
            ? [659, 831, 988, 1319, 1661, 1976]
            : event === 'finish'
              ? [659, 988, 1319]
              : [880, 1175]
      for (const [i, hz] of notes.entries()) {
        const tone = audio.createOscillator(),
          gain = audio.createGain()
        const start = now + i * (event === 'result' ? 0.09 : 0.058)
        tone.type = event === 'perfect' && i < 3 ? 'triangle' : 'sine'
        tone.frequency.value = hz * (streak >= 5 ? 1.25 : streak >= 3 ? 1.125 : 1)
        gain.gain.setValueAtTime(0, start)
        gain.gain.linearRampToValueAtTime(0.038, start + 0.009)
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.38)
        tone.connect(gain).connect(audio.destination)
        tone.start(start)
        tone.stop(start + 0.39)
      }
      return
    }
    noise ??= _cloth(audio)
    const volume = audio.createGain(),
      filter = audio.createBiquadFilter(),
      source = audio.createBufferSource()
    source.buffer = noise
    const tone = strokeSound(stain, tool)
    const variation = 1 + Math.sin(stroke++ * 0.71) * 0.08
    filter.type = 'bandpass'
    filter.Q.value = tone.q
    filter.frequency.setValueAtTime(tone.start * variation, now)
    filter.frequency.exponentialRampToValueAtTime(tone.end * variation, now + tone.length)
    volume.gain.setValueAtTime(0, now)
    volume.gain.linearRampToValueAtTime(tone.gain, now + 0.012)
    if (stain === 'dry') {
      volume.gain.linearRampToValueAtTime(0.004, now + 0.029)
      volume.gain.linearRampToValueAtTime(tone.gain * 0.8, now + 0.042)
    }
    volume.gain.exponentialRampToValueAtTime(0.0001, now + tone.length)
    source.connect(filter).connect(volume).connect(audio.destination)
    source.start()
    source.stop(now + tone.length)
  }
  function finish(perfect: boolean, streak = 0) {
    play(perfect ? 'perfect' : 'finish', undefined, undefined, perfect ? streak : 0)
  }
  return { play, finish, dispose: () => audio?.close() }
}
