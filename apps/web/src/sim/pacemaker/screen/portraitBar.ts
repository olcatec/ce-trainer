/**
 * バーチャルペースメーカプログラマの縦画面の上の帯(2026-12-20 オーナー決定: 帯・波形・タブを 1 枚の 2D に描く)。
 * 1 段目にモードとレート・心拍・患者、2 段目に速さ(×1/4〜×2)とペーパースピードのドロップダウン・
 * 一時停止(印だけ)・フリーズ・共有・全画面(2026-12-20 オーナー指示)。
 * 見た目はプログラマの帯(header.ts)に合わせる。押した後の状態は外(VirtualPacemaker)から sync で戻す
 */
import { Container, Graphics, type Text } from 'pixi.js'
import { modeLabel, type View } from '../types'
import type { Translate } from './actions'
import { Dropdown } from './dropdown'
import { PatientButton } from './patientButton'
import { BASE_PAPER_SPEED, PAPER_SPEEDS, VIRTUAL_SPEEDS } from './speeds'
import { THEME } from './theme'
import { Button, makeLabel } from './widgets'

const _ROW = 36
const _GAP = 8
/** 帯の高さ(2 段) */
export const PORTRAIT_BAR_HEIGHT = _GAP + _ROW + _GAP + _ROW + _GAP

export interface PortraitBarActions {
  setSpeed(value: number): void
  togglePause(): void
  toggleFreeze(): void
  openPatient(): void
  toggleFullscreen(): void
  setPaperSpeed(mmPerSecond: number): void
  /** 画面の縮尺(実寸)を合わせるダイアログを開く */
  openScreenScale(): void
  /** いまの状態のリンクを共有する(2026-12-20 オーナー指示) */
  share(): void
}

/** 一時停止(2 本の棒)と再開(右向きの三角)の印 */
function _pauseIcon(playing: boolean): Graphics {
  const g = new Graphics()
  if (playing) return g.rect(2, 0, 5, 16).rect(11, 0, 5, 16).fill(THEME.text)
  return g.poly([3, 0, 17, 8, 3, 16]).fill(THEME.text)
}

/** 全画面の印(四隅のかぎ) */
function _fullscreenIcon(exit: boolean): Graphics {
  const g = new Graphics()
  const s = 16
  const k = 5
  const corners: [number, number, number, number][] = [
    [0, 0, 1, 1],
    [s, 0, -1, 1],
    [0, s, 1, -1],
    [s, s, -1, -1]
  ]
  for (const [x, y, dx, dy] of corners) {
    // 全画面を終えるときは、かぎを内向きにする
    const ox = exit ? x + dx * k : x
    const oy = exit ? y + dy * k : y
    const hx = exit ? -dx : dx
    const hy = exit ? -dy : dy
    g.moveTo(ox + hx * k, oy)
      .lineTo(ox, oy)
      .lineTo(ox, oy + hy * k)
  }
  return g.stroke({ width: 2, color: THEME.text })
}

export class PortraitBar extends Container {
  private readonly _t: Translate
  private readonly _mode: Text
  private readonly _rate: Text
  private readonly _patient: PatientButton
  private readonly _speed: Dropdown<number>
  private readonly _paper: Dropdown<number>
  private readonly _pause: Button
  private readonly _pauseIcons: [Graphics, Graphics]
  private readonly _freeze: Button
  private readonly _icons: [Graphics, Graphics]

  constructor(width: number, t: Translate, actions: PortraitBarActions) {
    super()
    this._t = t
    const pad = 12
    const top = _GAP
    this._mode = makeLabel('—', 16, THEME.text, true)
    this._mode.anchor.set(0, 0.5)
    this._mode.position.set(pad, top + _ROW / 2)
    this._rate = makeLabel('', 15, THEME.ecg, true)
    this._rate.anchor.set(0, 0.5)
    this._rate.position.set(166, top + _ROW / 2)
    this._patient = new PatientButton(t, () => actions.openPatient())
    this._patient.position.set(width - pad - this._patient.width, top)

    const second = top + _ROW + _GAP
    let x = pad
    this._speed = new Dropdown<number>({
      width: 76,
      height: _ROW,
      options: VIRTUAL_SPEEDS,
      value: 1,
      fontSize: 14,
      onChange: value => actions.setSpeed(value)
    })
    this._speed.position.set(x, second)
    x += 76 + 6
    this._paper = new Dropdown<number>({
      width: 108,
      height: _ROW,
      options: PAPER_SPEEDS,
      value: BASE_PAPER_SPEED,
      fontSize: 14,
      listWidth: 132,
      onChange: value => actions.setPaperSpeed(value),
      footer: { label: t('縮尺を合わせる'), onSelect: () => actions.openScreenScale() }
    })
    this._paper.position.set(x, second)
    x += 108 + 6
    // 一時停止は印だけのボタン(止めている間は再開の印)
    const pause = new Container()
    this._pause = new Button({
      width: 48,
      height: _ROW,
      text: '',
      onRelease: () => actions.togglePause()
    })
    this._pauseIcons = [_pauseIcon(true), _pauseIcon(false)]
    for (const icon of this._pauseIcons) {
      icon.position.set(15, (_ROW - 16) / 2)
      icon.eventMode = 'none'
    }
    pause.addChild(this._pause, ...this._pauseIcons)
    pause.position.set(x, second)
    x += 48 + 6
    this._freeze = new Button({
      width: 96,
      height: _ROW,
      text: t('フリーズ'),
      onRelease: () => actions.toggleFreeze()
    })
    this._freeze.position.set(x, second)
    x += 96 + 6
    // 共有(押した出来事の中で端末の共有を開く)
    const share = new Button({
      width: 50,
      height: _ROW,
      text: t('共有'),
      fontSize: 14,
      onRelease: () => actions.share()
    })
    share.position.set(x, second)
    // 全画面(印だけのボタン)。全画面に入る・出る印を切り替える
    const enterIcon = _fullscreenIcon(false)
    const exitIcon = _fullscreenIcon(true)
    exitIcon.visible = false
    this._icons = [enterIcon, exitIcon]
    const fullscreen = new Container()
    const button = new Button({
      width: 48,
      height: _ROW,
      text: '',
      onRelease: () => actions.toggleFullscreen()
    })
    for (const icon of this._icons) {
      icon.position.set(16, (_ROW - 16) / 2)
      icon.eventMode = 'none'
    }
    fullscreen.addChild(button, enterIcon, exitIcon)
    fullscreen.position.set(width - pad - 48, second)

    this.addChild(this._mode, this._rate, this._patient)
    this.addChild(this._speed, this._paper, pause, this._freeze, share, fullscreen)
    this.syncSpeed(1)
  }

  /** モードとレート・患者の活動 */
  setView(view: View): void {
    const output = view.output
    const switched = output.mode_switched ? ' ⇄' : ''
    this._mode.text = `${modeLabel(output.mode, output.rate_response)}${switched}  ${this._t('{value} /分', { value: output.rate_bpm })}`
    this._mode.style.fill =
      view.test !== null || view.sensing !== null || output.mode_switched ? THEME.warn : THEME.text
    this._patient.setActivity(view.activity)
    // 心拍はモードの後ろに続ける(モードの字の長さが変わるため)
    this._rate.x = this._mode.x + this._mode.width + 14
  }

  /** 心拍(心室の興奮の間隔から。誤感知のマーカーは数えない) */
  setInterval(intervalMs: number | null): void {
    const value = intervalMs ? Math.round(60_000 / intervalMs) : null
    this._rate.text =
      value === null
        ? `${this._t('心拍')} —`
        : `${this._t('心拍')} ${this._t('{value} /分', { value })}`
  }

  /** 速さ(0 は一時停止)をボタンに映す */
  syncSpeed(value: number): void {
    const paused = value === 0
    if (!paused) this._speed.setValue(value)
    this._pauseIcons[0].visible = !paused
    this._pauseIcons[1].visible = paused
    this._pause.setActive(paused)
  }

  syncPaperSpeed(mmPerSecond: number): void {
    this._paper.setValue(mmPerSecond)
  }

  setFrozen(frozen: boolean): void {
    this._freeze.setText(frozen ? this._t('フリーズ解除') : this._t('フリーズ'))
    this._freeze.setActive(frozen)
  }

  setFullscreen(active: boolean): void {
    this._icons[0].visible = !active
    this._icons[1].visible = active
  }
}
