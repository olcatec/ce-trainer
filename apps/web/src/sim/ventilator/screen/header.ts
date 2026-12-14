/**
 * 呼吸器の画面の上の段: モード・患者の区分・アラームの文・消音と酸素 100 % の残り・進んでいる測定。
 * いちばん上の段にモードとアラームの文を置くのは複数社に共通の作法。アラームは優先度の高が赤・中が黄(複数社に共通)で、
 * 色だけでなく形(高は三角・中はひし形・低は丸)と文(「優先度 高」など)でも分ける。高はシミュレーションの時計で点滅する。
 * 右上に消音(2 分)と酸素 100 %(2 分)のボタンを独立して置く(よく使うので、スマホのどのタブでも押せるように。
 * 2026-12-14 オーナー指示)。入っている間は残り時間をボタンに出す
 */
import { Container, Graphics, type Text } from 'pixi.js'
import type { Translate } from '@/i18n'
import { Button, makeLabel } from '@/sim/pacemaker/screen/widgets'
import type { View } from '../types'
import { clock } from './format'
import { MODE_NAME } from './fields'
import type { Box } from './layout'
import type { PanelModel } from './panelModel'
import { alarmLabelKey, PRIORITY_LABEL, ventAlarmsOf } from './ventAlarms'
import { alarmColors, VENT_THEME, type AlarmPriority } from './ventTheme'

const _NPPV_TYPE: Record<string, string> = { S: 'S', ST: 'S/T', CPAP: 'CPAP' }

function _set(text: Text, next: string): void {
  if (text.text !== next) text.text = next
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

export class VentHeader extends Container {
  private readonly _mode: Text
  private readonly _banner = new Graphics()
  private readonly _alarm: Text
  private readonly _more: Text
  private readonly _status: Text
  private readonly _bannerBox: Box
  private readonly _silence: Button
  private readonly _o2: Button
  private _key = ''
  private _o2On = false
  private readonly _wide: boolean

  constructor(
    private readonly _box: Box,
    private readonly _font: number,
    private readonly _t: Translate,
    model: PanelModel,
    wide: boolean
  ) {
    super()
    this._wide = wide
    const buttonWidth = wide ? 150 : 104
    const buttonHeight = _box.height - 10
    const buttonsWidth = buttonWidth * 2 + 8 + 8
    this._silence = new Button({
      width: buttonWidth,
      height: buttonHeight,
      text: _t('消音 2 分'),
      fontSize: _font - 6,
      onPress: () => void model.silence()
    })
    this._o2 = new Button({
      width: buttonWidth,
      height: buttonHeight,
      text: _t('酸素 100 %'),
      fontSize: _font - 6,
      onPress: () => void model.o2Boost(!this._o2On)
    })
    const right = _box.x + _box.width - 8
    this._o2.position.set(right - buttonWidth, _box.y + 5)
    this._silence.position.set(right - buttonWidth * 2 - 8, _box.y + 5)
    const modeWidth = Math.round(_box.width * (wide ? 0.18 : 0.19))
    const statusWidth = (wide ? 170 : 0) + buttonsWidth
    this._bannerBox = {
      x: _box.x + modeWidth,
      y: _box.y + 6,
      width: _box.width - modeWidth - statusWidth,
      height: _box.height - 12
    }
    this._mode = makeLabel('--', wide ? _font : _font - 4, VENT_THEME.text, true)
    this._mode.position.set(_box.x + 12, _box.y + _box.height / 2)
    this._mode.anchor.set(0, 0.5)
    this._alarm = makeLabel('', wide ? _font - 2 : _font - 7, VENT_THEME.text, true)
    this._alarm.anchor.set(0, 0.5)
    this._alarm.position.set(this._bannerBox.x + _font * 1.8, _box.y + _box.height / 2)
    this._more = makeLabel('', wide ? _font - 6 : _font - 9, VENT_THEME.text, true)
    this._more.anchor.set(1, 0.5)
    this._more.position.set(this._bannerBox.x + this._bannerBox.width - 8, _box.y + _box.height / 2)
    this._status = makeLabel('', _font - 6, VENT_THEME.dim, true)
    this._status.anchor.set(1, 0.5)
    this._status.position.set(right - buttonsWidth + 4, _box.y + _box.height / 2)
    this._status.style.align = 'right'
    this._status.visible = wide
    this.addChild(this._mode, this._banner, this._alarm, this._more, this._status)
    this.addChild(this._silence, this._o2)
  }

  update(view: View): void {
    const s = view.settings
    const type = s.mode === 'NPPV' ? ` ${_NPPV_TYPE[String(s['nppv_type'])] ?? ''}` : ''
    // スマホは幅が狭いので患者の区分を省く(モードとアラームの文を優先)
    const patient = this._wide ? `  ${this._t('成人')}` : ''
    _set(this._mode, `${MODE_NAME[s.mode] ?? s.mode}${type}${patient}`)
    this._updateAlarm(view)
    this._updateStatus(view)
  }

  private _updateAlarm(view: View): void {
    const alarms = ventAlarmsOf(view)
    const top = alarms[0]
    const blinkOff = top?.priority === 'high' && Math.floor(view.tick / 500) % 2 === 1
    const key = `${top?.alarm}|${top?.priority}|${alarms.length}|${blinkOff}`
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
    g.roundRect(b.x, b.y, b.width, b.height, 8).fill({ color: fill, alpha: blinkOff ? 0.45 : 1 })
    _shape(g, top.priority, b.x + this._font * 0.9, b.y + b.height / 2, this._font * 0.45)
    const labelKey = alarmLabelKey(top.alarm)
    const message = labelKey ? this._t(labelKey) : top.alarm
    _set(this._alarm, `${this._t(PRIORITY_LABEL[top.priority])}  ${message}`)
    this._alarm.style.fill = text
    _set(
      this._more,
      alarms.length > 1 ? this._t('ほか {count} 件', { count: alarms.length - 1 }) : ''
    )
    this._more.style.fill = text
  }

  private _updateStatus(view: View): void {
    const parts: string[] = []
    if (view.maneuver === 'insp_hold') parts.push(this._t('吸気ホールド中'))
    else if (view.maneuver === 'exp_hold') parts.push(this._t('呼気ホールド中'))
    else if (view.maneuver === 'p01') parts.push(this._t('P0.1 測定中'))
    if (view.backup) parts.push(this._t('バックアップ換気'))
    _set(this._status, parts.join('  '))
    this._status.style.fill = VENT_THEME.dim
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
