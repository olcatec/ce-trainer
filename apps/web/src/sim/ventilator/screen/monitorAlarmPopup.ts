/**
 * 生体情報モニタの上下限の窓(HR・ART・SpO2・EtCO2。2026-12-15 オーナー指示)。モニタの数値の窓を押すと、モニタの上に開く。
 * 左にその種類の縦のバー(alarmBarsView.ts。上限・下限の欄を押して選ぶ)、右に調整の区画(panelAdjust.ts。スライダー・増減・確定・取消)。
 * PC はモニタの波形の部分だけを覆い、数値の窓は見えたままにする。スマホはモニタ全体を覆う(波形の部分だけでは狭い)。
 * 状態は MonitorAlarmModel(monitorAlarms.ts。DOM の操作と同じものを使う)
 */
import { Container, Graphics, type Text } from 'pixi.js'
import type { MessageKey, Translate } from '@/i18n'
import { Button, makeLabel } from '@/sim/pacemaker/screen/widgets'
import type { View } from '../types'
import { AlarmBarsView } from './alarmBarsView'
import { FRAME, MIN_TOUCH, type Box, type ScreenLayout } from './layout'
import type { MonitorAlarmModel } from './monitorAlarms'
import { PanelAdjust } from './panelAdjust'
import { widenHitArea } from './parts'
import { VENT_THEME } from './ventTheme'

const _NAME: Record<string, MessageKey> = {
  hr: 'HR',
  abp: 'ART(収縮期)',
  spo2: 'SpO2',
  etco2: 'EtCO2'
}

export class MonitorAlarmPopup extends Container {
  private readonly _title: Text
  private readonly _message: Text
  private readonly _bars: AlarmBarsView
  private readonly _adjust: PanelAdjust
  private readonly _off: () => void
  private _view: View | null = null

  constructor(
    box: Box,
    kind: ScreenLayout,
    font: { label: number; value: number; small: number },
    private readonly _model: MonitorAlarmModel,
    private readonly _t: Translate
  ) {
    super()
    const touch = MIN_TOUCH[kind]
    // 下の数値の窓・波形に押した知らせを通さない
    const back = new Graphics()
      .roundRect(box.x, box.y, box.width, box.height, 10)
      .fill(FRAME.panelFill)
      .stroke({ width: 2, color: VENT_THEME.selected })
    back.eventMode = 'static'
    this.addChild(back)
    const headerHeight = 56
    this._title = makeLabel('', font.label + 4, VENT_THEME.text, true)
    this._title.anchor.set(0, 0.5)
    this._title.position.set(box.x + 16, box.y + headerHeight / 2 + 4)
    const closeWidth = 120
    const close = new Button({
      width: closeWidth,
      height: 44,
      text: _t('閉じる'),
      fontSize: font.label,
      onPress: () => _model.close()
    })
    close.position.set(box.x + box.width - closeWidth - 12, box.y + 10)
    widenHitArea(close, closeWidth, 44, touch)
    const bodyY = box.y + headerHeight + 8
    const bodyHeight = box.height - headerHeight - 20
    const barsWidth = Math.min(300, Math.round(box.width * 0.4))
    // バーは「左にバー・右に上限と下限の欄」の形(窓が低いので、PC の操作パネルと同じ形)
    this._bars = new AlarmBarsView(
      { x: box.x + 12, y: bodyY, width: barsWidth, height: bodyHeight },
      'wide',
      font,
      _t,
      field => _model.select(_model.selected === field ? null : field)
    )
    const adjustX = box.x + 12 + barsWidth + 16
    const adjustWidth = box.x + box.width - 12 - adjustX
    const messageHeight = 44
    this._adjust = new PanelAdjust(
      { x: adjustX, y: bodyY, width: adjustWidth, height: bodyHeight - messageHeight },
      'compact',
      font,
      _model,
      _t
    )
    this._message = makeLabel('', font.small, VENT_THEME.dim, true)
    this._message.anchor.set(0, 0.5)
    this._message.position.set(adjustX, bodyY + bodyHeight - messageHeight / 2)
    this._message.style.wordWrap = true
    this._message.style.wordWrapWidth = adjustWidth
    this.addChild(this._title, close, this._bars, this._adjust, this._message)
    this._off = _model.onChange(() => this.refresh())
    this.refresh()
  }

  setView(view: View): void {
    this._view = view
    if (this.visible) this._bars.update(this._model.items(), view, this._model.selected)
  }

  refresh(): void {
    const m = this._model
    this.visible = m.group !== null
    if (!m.group) return
    const name = this._t(_NAME[m.group] ?? 'SpO2')
    this._title.text = this._t('{name} のアラーム', { name })
    this._bars.update(m.items(), this._view, m.selected)
    this._adjust.update('')
    const pending = m.pendingCount()
    if (m.error) {
      this._message.text = this._t('受け付けられませんでした: {reason}(設定は元のままです)', {
        reason: m.error
      })
      this._message.style.fill = VENT_THEME.alarmHigh
    } else if (pending > 0) {
      this._message.text = this._t('未確定の変更 {count} 件。「確定」で決まります', {
        count: pending
      })
      this._message.style.fill = VENT_THEME.pending
    } else {
      this._message.text = ''
    }
  }

  override destroy(options?: Parameters<Container['destroy']>[0]): void {
    this._off()
    super.destroy(options)
  }
}
