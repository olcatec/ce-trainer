/**
 * 呼吸器の画面の上の段: モード・患者の区分・アラームの文・消音と酸素 100 % の残り・進んでいる測定。
 * いちばん上の段にモードとアラームの文を置くのは複数社に共通の作法。アラームは優先度の高が赤・中が黄(複数社に共通)で、
 * 色だけでなく形(高は三角・中はひし形・低は丸)と文(「優先度 高」など)でも分ける。高はシミュレーションの時計で点滅する。
 * 右上に消音(2 分)と酸素 100 %(2 分)のボタンを独立して置く(よく使うので、スマホのどのタブでも押せるように。
 * 2026-12-14 オーナー指示)。入っている間は残り時間をボタンに出す。
 * 消音の左に「設定」「アラーム」(操作パネルの区画を開く。アイコンつき・設定は特に大事なので青緑の地で目立たせる。
 * 2026-12-15 オーナー指示)。開いている区画のボタンは枠を光らせ、もう一度押すと閉じる
 * ボタンの左に、手技中(ホールド・P0.1・点検など)とバックアップ換気の印を 2 行までの枠で出す(headerStatus.ts)。
 * PC は枠の場所をいつも取っておき長い文で、スマホは出す間だけアラームの帯を縮めて短い文で出す(ボタンを押しのけない)
 */
import { Container, Graphics, type Text } from 'pixi.js'
import type { Translate } from '@/i18n'
import { Button, makeLabel } from '@/sim/pacemaker/screen/widgets'
import type { View } from '../types'
import { clock } from './format'
import { MODE_NAME } from './fields'
import { headerStatus } from './headerStatus'
import { MIN_TOUCH, type Box } from './layout'
import { widenHitArea } from './parts'
import type { PanelModel } from './panelModel'
import { alarmLabelKey, PRIORITY_LABEL, ventAlarmsOf } from './ventAlarms'
import { alarmColors, VENT_THEME, type AlarmPriority } from './ventTheme'

const _NPPV_TYPE: Record<string, string> = { S: 'S', ST: 'S/T', CPAP: 'CPAP' }

function _set(text: Text, next: string): void {
  if (text.text !== next) text.text = next
}

/** 字の幅が room を超えるときだけ縮める(半分まで) */
function _fitWidth(text: Text, room: number): void {
  text.scale.set(1)
  if (text.width > room && room > 0) text.scale.set(Math.max(0.5, room / text.width))
}

/** 優先度の形(色に頼らない印) */
function _shape(g: Graphics, priority: AlarmPriority, cx: number, cy: number, r: number): void {
  if (priority === 'high') {
    g.poly([cx, cy - r, cx + r, cy + r * 0.8, cx - r, cy + r * 0.8]).fill(0xffffff)
  } else if (priority === 'medium') {
    g.poly([cx, cy - r, cx + r, cy, cx, cy + r, cx - r, cy]).fill(0x0b0f17)
  } else {
    g.circle(cx, cy, r * 0.8).fill(0x0b0f17)
  }
}

/** 消音のアイコン: 斜線の入ったスピーカー */
function _silenceIcon(size: number, color: number): Container {
  const s = size
  const g = new Graphics()
  g.poly([
    0,
    s * 0.35,
    s * 0.25,
    s * 0.35,
    s * 0.55,
    s * 0.08,
    s * 0.55,
    s * 0.92,
    s * 0.25,
    s * 0.65,
    0,
    s * 0.65
  ]).fill(color)
  g.moveTo(s * 0.68, s * 0.3)
    .lineTo(s * 0.98, s * 0.7)
    .moveTo(s * 0.98, s * 0.3)
    .lineTo(s * 0.68, s * 0.7)
    .stroke({ width: Math.max(2, s * 0.1), color, cap: 'round' })
  return g
}

/** 設定のアイコン: 調整のつまみ(横の線 3 本につまみ) */
function _settingsIcon(size: number, color: number): Container {
  const s = size
  const g = new Graphics()
  const rows: Array<[number, number]> = [
    [0.2, 0.3],
    [0.5, 0.7],
    [0.8, 0.45]
  ]
  for (const [y] of rows) g.moveTo(0, s * y).lineTo(s, s * y)
  g.stroke({ width: Math.max(2, s * 0.09), color, cap: 'round' })
  for (const [y, x] of rows) g.circle(s * x, s * y, s * 0.13).fill(color)
  return g
}

/** アラームのアイコン: ベル */
function _alarmIcon(size: number, color: number): Container {
  const s = size
  const g = new Graphics()
  g.circle(s * 0.5, s * 0.1, s * 0.07).fill(color)
  g.moveTo(s * 0.12, s * 0.78)
    .lineTo(s * 0.22, s * 0.62)
    .lineTo(s * 0.22, s * 0.45)
    .arc(s * 0.5, s * 0.45, s * 0.28, Math.PI, 0)
    .lineTo(s * 0.78, s * 0.62)
    .lineTo(s * 0.88, s * 0.78)
    .closePath()
    .fill(color)
  g.circle(s * 0.5, s * 0.88, s * 0.1).fill(color)
  return g
}

/** 酸素 100 % のアイコン: 丸に O₂ */
function _o2Icon(size: number, color: number): Container {
  const root = new Container()
  const r = size / 2
  root.addChild(new Graphics().circle(r, r, r - 1).stroke({ width: 2, color }))
  const label = makeLabel('O₂', Math.round(size * 0.48), color, true)
  label.anchor.set(0.5)
  label.position.set(r, r + 0.5)
  root.addChild(label)
  return root
}

export class VentHeader extends Container {
  private readonly _mode: Text
  private readonly _banner = new Graphics()
  private readonly _alarm: Text
  private readonly _more: Text
  private readonly _statusFrame = new Graphics()
  private readonly _status: Text
  /** アラームの帯の場所(スマホは手技中・バックアップの印を出す間だけ縮める) */
  private readonly _bannerFull: Box
  private _bannerBox: Box
  /** 手技中・バックアップの印の枠の幅 */
  private readonly _statusWidth: number
  private _statusKey = ''
  private readonly _silence: Button
  private readonly _o2: Button
  private readonly _settings: Button
  private readonly _alarms: Button
  private _key = ''
  private _o2On = false
  private readonly _wide: boolean

  constructor(
    private readonly _box: Box,
    private readonly _font: number,
    private readonly _t: Translate,
    private readonly _model: PanelModel,
    wide: boolean
  ) {
    const model = _model
    super()
    this._wide = wide
    const buttonWidth = wide ? 136 : 92
    const sectionWidth = wide ? 124 : 92
    const buttonHeight = _box.height - 10
    const gap = wide ? 8 : 6
    const buttonsWidth = buttonWidth * 2 + sectionWidth * 2 + gap * 3 + 8
    // アイコンを付け、消音は橙の地にする(2026-12-15 オーナー指示)
    const iconSize = Math.round(Math.min(buttonHeight * 0.55, _font - 4))
    this._silence = new Button({
      width: buttonWidth,
      height: buttonHeight,
      text: _t('消音 2 分'),
      fontSize: _font - 6,
      variant: 'warning',
      icon: _silenceIcon(iconSize, 0xffffff),
      onPress: () => void model.silence()
    })
    this._o2 = new Button({
      width: buttonWidth,
      height: buttonHeight,
      text: _t('酸素 100 %'),
      fontSize: _font - 6,
      icon: _o2Icon(iconSize, VENT_THEME.text),
      onPress: () => void model.o2Boost(!this._o2On)
    })
    this._settings = new Button({
      width: sectionWidth,
      height: buttonHeight,
      text: _t('設定'),
      fontSize: _font - 5,
      variant: 'primary',
      icon: _settingsIcon(iconSize, 0xffffff),
      onPress: () => model.pressSection('settings')
    })
    this._alarms = new Button({
      width: sectionWidth,
      height: buttonHeight,
      text: _t('アラーム'),
      fontSize: _font - 6,
      icon: _alarmIcon(iconSize, VENT_THEME.text),
      onPress: () => model.pressSection('alarms')
    })
    // CSS で縮んで出るので、当たりの範囲を指で押せる大きさに広げる(縦だけ。横は隣のボタンと重ねない)
    const touch = MIN_TOUCH[wide ? 'wide' : 'compact']
    widenHitArea(this._silence, buttonWidth, buttonHeight, Math.min(touch, buttonWidth))
    widenHitArea(this._o2, buttonWidth, buttonHeight, Math.min(touch, buttonWidth))
    widenHitArea(this._settings, sectionWidth, buttonHeight, Math.min(touch, sectionWidth))
    widenHitArea(this._alarms, sectionWidth, buttonHeight, Math.min(touch, sectionWidth))
    const right = _box.x + _box.width - 8
    this._o2.position.set(right - buttonWidth, _box.y + 5)
    this._silence.position.set(right - buttonWidth * 2 - gap, _box.y + 5)
    this._alarms.position.set(right - buttonWidth * 2 - sectionWidth - gap * 2, _box.y + 5)
    this._settings.position.set(right - buttonWidth * 2 - sectionWidth * 2 - gap * 3, _box.y + 5)
    const modeWidth = Math.round(_box.width * (wide ? 0.18 : 0.19))
    this._statusWidth = wide ? 170 : 108
    // PC は印の枠の場所をいつも取っておく(帯の幅が変わらないように)。スマホは帯を縮めて出す
    const reserved = (wide ? this._statusWidth + 8 : 0) + buttonsWidth
    this._bannerFull = {
      x: _box.x + modeWidth,
      y: _box.y + 6,
      width: _box.width - modeWidth - reserved,
      height: _box.height - 12
    }
    this._bannerBox = this._bannerFull
    this._mode = makeLabel('--', wide ? _font : _font - 4, VENT_THEME.text, true)
    this._mode.position.set(_box.x + 12, _box.y + _box.height / 2)
    this._mode.anchor.set(0, 0.5)
    this._alarm = makeLabel('', wide ? _font - 2 : _font - 7, VENT_THEME.text, true)
    this._alarm.anchor.set(0, 0.5)
    this._alarm.position.set(this._bannerBox.x + _font * 1.8, _box.y + _box.height / 2)
    this._more = makeLabel('', wide ? _font - 6 : _font - 9, VENT_THEME.text, true)
    this._more.anchor.set(1, 0.5)
    this._more.position.set(this._bannerBox.x + this._bannerBox.width - 8, _box.y + _box.height / 2)
    // 印の枠: ボタンのすぐ左。2 行(手技中・バックアップ)が収まる字の大きさにする
    const statusFont = wide ? _font - 7 : _font - 9
    this._status = makeLabel('', statusFont, VENT_THEME.pending, true)
    this._status.anchor.set(0.5, 0.5)
    this._status.position.set(
      right - buttonsWidth - this._statusWidth / 2,
      _box.y + _box.height / 2
    )
    this._status.style.align = 'center'
    this._status.style.lineHeight = Math.round(statusFont * 1.15)
    this.addChild(this._mode, this._banner, this._alarm, this._more)
    this.addChild(this._statusFrame, this._status)
    this.addChild(this._settings, this._alarms, this._silence, this._o2)
  }

  update(view: View): void {
    const s = view.settings
    const type = s.mode === 'NPPV' ? ` ${_NPPV_TYPE[String(s['nppv_type'])] ?? ''}` : ''
    // スマホは幅が狭いので患者の区分を省く(モードとアラームの文を優先)
    const patient = this._wide ? `  ${this._t('成人')}` : ''
    _set(this._mode, `${MODE_NAME[s.mode] ?? s.mode}${type}${patient}`)
    this._updateStatus(view)
    this._updateAlarm(view)
    this._updateButtons(view)
  }

  private _updateAlarm(view: View): void {
    const alarms = ventAlarmsOf(view)
    const top = alarms[0]
    const blinkOff = top?.priority === 'high' && Math.floor(view.tick / 500) % 2 === 1
    const key = `${top?.alarm}|${top?.priority}|${alarms.length}|${blinkOff}|${this._bannerBox.width}`
    if (key === this._key) return
    this._key = key
    const g = this._banner.clear()
    if (!top) {
      _set(this._alarm, '')
      _set(this._more, '')
      return
    }
    const { fill, text } = alarmColors(top.priority)
    const b = this._bannerBox
    this._more.x = b.x + b.width - 8
    g.roundRect(b.x, b.y, b.width, b.height, 8).fill({ color: fill, alpha: blinkOff ? 0.45 : 1 })
    _shape(g, top.priority, b.x + this._font * 0.9, b.y + b.height / 2, this._font * 0.45)
    const labelKey = alarmLabelKey(top.alarm)
    const message = labelKey ? this._t(labelKey) : top.alarm
    _set(this._alarm, `${this._t(PRIORITY_LABEL[top.priority])}  ${message}`)
    this._alarm.style.fill = text
    // スマホで印を出して帯が狭いときは「+N」に縮める(アラームの文を縮めすぎないように)
    const narrow = b.width < this._bannerFull.width
    const others = alarms.length - 1
    _set(
      this._more,
      others <= 0 ? '' : narrow ? `+${others}` : this._t('ほか {count} 件', { count: others })
    )
    this._more.style.fill = text
    // 帯に収まらなければ文を縮める(スマホで印を出して帯が狭くなったとき・長いアラームの名前)
    const moreWidth = this._more.text ? this._more.width + 12 : 0
    _fitWidth(this._alarm, b.x + b.width - 8 - moreWidth - this._alarm.x)
  }

  /** 手技中・バックアップの印(1 行ずつ。無ければ枠ごと消す。スマホは出す間だけ帯を縮める) */
  private _updateStatus(view: View): void {
    const { procedure, backup } = headerStatus(view)
    const lines = [procedure, backup]
      .filter(label => label !== null)
      .map(label => this._t(this._wide ? label.long : label.short))
    const key = lines.join('\n')
    if (key === this._statusKey) return
    this._statusKey = key
    _set(this._status, key)
    _fitWidth(this._status, this._statusWidth - 10)
    const frame = this._statusFrame.clear()
    const full = this._bannerFull
    const shown = lines.length > 0
    if (!this._wide) {
      this._bannerBox = shown ? { ...full, width: full.width - this._statusWidth - 8 } : full
    }
    if (!shown) return
    const x = this._status.x - this._statusWidth / 2
    frame
      .roundRect(x, full.y, this._statusWidth, full.height, 8)
      .stroke({ width: 2, color: VENT_THEME.pending })
  }

  private _updateButtons(view: View): void {
    const hidden = this._model.panelHidden?.() ?? false
    this._settings.setActive(!hidden && this._model.section === 'settings')
    this._alarms.setActive(!hidden && this._model.section === 'alarms')
    const silence = view.silence_left_ms
    this._silence.setText(
      silence !== null ? this._t('消音 {time}', { time: clock(silence) }) : this._t('消音 2 分')
    )
    this._silence.setActive(silence !== null)
    const o2 = view.o2_boost_left_ms
    this._o2On = o2 !== null
    this._o2.setText(
      o2 !== null ? this._t('O2 100 % {time}', { time: clock(o2) }) : this._t('酸素 100 %')
    )
    this._o2.setActive(o2 !== null)
  }
}
