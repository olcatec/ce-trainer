// 臨床の監修に渡す確認表を、シナリオ(YAML)から作る。
// 出力: docs/review/pacemaker.md(シナリオを直したら作り直す)
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SRC = join(ROOT, 'scenarios', 'pacemaker')
const OUT = join(ROOT, 'docs', 'review', 'pacemaker.md')

const PROBLEM = {
  none: 'なし',
  capture_failure: '捕捉不全',
  undersensing: 'アンダーセンシング',
  oversensing: 'オーバーセンシング',
  lead_fracture: 'リードの断線',
  insulation_failure: 'リードの絶縁不良',
  battery_depletion: '電池の消耗',
  pmt: 'PMT',
  pacemaker_syndrome: 'ペースメーカー症候群',
  rnrvas: 'RNRVAS'
}
const BLOCK = {
  none: 'なし',
  wenckebach: 'Wenckebach',
  mobitz2: 'Mobitz II',
  complete: '完全'
}

const bpm = ms => Math.round(60000 / ms)
const volts = cv => (cv / 100).toFixed(2)
const mv = uv => (uv / 1000).toFixed(uv % 1000 === 0 ? 1 : 2)
/** Lapicque の式で、パルス幅 0.4 ms の閾値 */
const threshold = lead =>
  volts(
    Math.ceil(
      (lead.rheobase_na * (400 + lead.chronaxie_us) * lead.impedance_ohm) / (400 * 10_000_000)
    )
  )

function _heart(h) {
  const parts = []
  if (h.atrial_rhythm === 'af')
    parts.push(`心房細動(f 波 ${h.af_cycle_ms?.join('〜') ?? '150〜250'} ms)`)
  else {
    let sinus = `洞調律 ${bpm(h.sinus_cycle_ms)} /分`
    if (h.sinus_cycle_active_ms) sinus += `(速歩で ${bpm(h.sinus_cycle_active_ms)} /分)`
    if (h.sinus_pause_every)
      sinus += `・${h.sinus_pause_every} 拍ごとに ${h.sinus_pause_ms} ms の洞停止`
    parts.push(sinus)
  }
  let av = `房室伝導 ${h.av_conduction_ms ?? '-'} ms・ブロック ${BLOCK[h.av_block] ?? h.av_block}`
  if (h.block_every) av += `(${h.block_every} 拍に 1 つ)`
  parts.push(av)
  parts.push(h.escape_cycle_ms ? `補充調律 ${bpm(h.escape_cycle_ms)} /分` : '補充調律なし')
  if (h.va_conduction_ms) parts.push(`室房伝導 ${h.va_conduction_ms} ms`)
  const coupling = h.pvc_coupling_ms ?? 450
  if (h.pvc_every) parts.push(`心室期外収縮 ${h.pvc_every} 拍に 1 つ(連結期 ${coupling} ms)`)
  if (h.pvc_percent) parts.push(`心室期外収縮 ランダム ${h.pvc_percent}%(連結期 ${coupling} ms)`)
  return parts.join('・')
}

function _lead(name, lead, wave) {
  if (!lead) return null
  const parts = [
    `閾値 ${threshold(lead)} V(0.4 ms)`,
    `${wave} ${mv(lead[wave === 'P 波' ? 'p_wave_uv' : 'r_wave_uv'])} mV`
  ]
  parts.push(`抵抗 ${lead.impedance_ohm} Ω`)
  if (lead.t_wave_uv) parts.push(`T 波 ${mv(lead.t_wave_uv)} mV`)
  if (lead.far_field_uv) parts.push(`遠隔 R 波 ${mv(lead.far_field_uv)} mV`)
  if (lead.pvc_r_wave_uv) parts.push(`PVC の R 波 ${mv(lead.pvc_r_wave_uv)} mV`)
  if (lead.intermittent_failure_percent)
    parts.push(`断続的な不全 ${lead.intermittent_failure_percent}%`)
  return `${name}: ${parts.join('・')}`
}

function _device(d) {
  const parts = [`${d.mode} ${d.lower_rate_bpm}/${d.upper_rate_bpm ?? '-'} /分`]
  if (d.av_delay_ms) parts.push(`AV ${d.av_delay_ms}・PV ${d.pv_delay_ms ?? 150} ms`)
  if (d.a_amplitude_cv)
    parts.push(
      `A ${volts(d.a_amplitude_cv)} V/${d.a_pulse_width_us / 1000} ms・感度 ${mv(d.a_sensitivity_uv)} mV`
    )
  if (d.v_amplitude_cv)
    parts.push(
      `V ${volts(d.v_amplitude_cv)} V/${d.v_pulse_width_us / 1000} ms・感度 ${mv(d.v_sensitivity_uv)} mV`
    )
  if (d.pvarp_ms) parts.push(`PVARP ${d.pvarp_ms} ms`)
  if (d.rate_response) parts.push(`レート応答(最大 ${d.max_sensor_rate_bpm ?? 120} /分)`)
  if (d.mode_switch === false) parts.push('モードスイッチ切')
  if (d.pvc_response) parts.push('PVC 応答 入')
  if (d.pmt_intervention) parts.push('PMT の停止 入')
  if (d.vp_min && d.vp_min !== 'off')
    parts.push(`心室ペーシング抑制 ${d.vp_min === 'av_search' ? 'AV 延長サーチ' : '心房優先'}`)
  return parts.join('・')
}

function _case(s) {
  const b = s.history.battery
  const lines = [
    `## ${s.id} ${s.debrief.diagnosis}`,
    '',
    `- 正解の問題点: ${PROBLEM[s.debrief.problem ?? 'none']}`,
    `- 心臓: ${_heart(s.heart)}`,
    _lead('- 心房リード', s.leads.a, 'P 波'),
    _lead('- 心室リード', s.leads.v, 'R 波'),
    `- 植込みの設定: ${_device(s.device)}`,
    `- 電池: ${(b.voltage_cv / 100).toFixed(2)} V・残り ${b.remaining_months} か月・マグネットレート ${b.magnet_rate_bpm} /分(${b.status.toUpperCase()})`,
    s.rubric.score_threshold === false ? '- 採点: 閾値は採点しない' : null,
    '',
    `> ${s.debrief.explanation}`,
    ''
  ]
  for (const ref of s.debrief.references ?? []) lines.push(`- 出典: [${ref.title}](${ref.url})`)
  lines.push(
    '',
    '- [ ] 波形とホームの表示が、この診断として不自然でない',
    '- [ ] 解説(対処・報告のしかた)が妥当',
    '- [ ] 数値が臨床でありうる範囲',
    '- 指摘:',
    ''
  )
  return lines.filter(line => line !== null).join('\n')
}

const files = (await readdir(SRC)).filter(f => f.endsWith('.yaml')).sort()
const scenarios = await Promise.all(
  files.map(async f => parse(await readFile(join(SRC, f), 'utf8')))
)
const head = await readFile(join(ROOT, 'scripts', 'review-sheet.head.md'), 'utf8')
await mkdir(dirname(OUT), { recursive: true })
await writeFile(OUT, `${head.trim()}\n\n${scenarios.map(_case).join('\n')}`)
console.log(`${scenarios.length} 症例を書きました: ${OUT}`)
