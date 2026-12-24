/**
 * 操作パネルの状態(PixiJS に依らない。キャンバスと DOM の操作の両方が、これを通して操作する)。
 * 設定の変更は「選ぶ → 調整 → 確定」の 3 段階(複数社に共通の作法。docs/research/ventilator-ui.md)。
 * 確定まではコアに送らない。いくつかの項目を調整してから、まとめて 1 回で確定する(コアが設定の全体で制約を見るため)。
 * 項目・範囲・刻みはコアの settings_spec() から作る。コアがエラーで返したら、理由を残して調整を捨てる(設定は元のまま)。
 * 区画は「設定」「アラーム」「操作」(ホールド・P0.1。2026-12-14 オーナー指示)。スマホは 3 つのタブで、PC も
 * 「設定」「アラーム」のタブで排他的に切り替える(2026-12-14 オーナー指示。PC のホールド・P0.1 はタブの右にいつも出し、
 * 「閉じる」で区画を 'actions' にする = パネルを閉じる)。「確定」「取消」は開いている区画の分だけを扱う。
 * 消音と酸素 100 % は呼吸器の画面の右上のボタン(区画に入れない)
 */
import type { Command, FieldSpec, SettingsSpec, VentMode, View } from '../types'
import { snapToStep } from './fields'
import { modeOptions, visibleFields } from './panelFields'
import { CommandRunner, type SendCommand } from './panelRunner'

export type PanelSection = 'settings' | 'alarms' | 'actions'
/** 設定の項目を持つ区画 */
export type FieldSection = Exclude<PanelSection, 'actions'>
export type DraftValue = number | string
/** 区画の見せ方: 絵(模式の波形の各部分に置く)か一覧 */
export type SectionView = 'diagram' | 'list'

export interface PanelItem {
  spec: FieldSpec
  /** 調整中の値か、確定した値(無ければ undefined) */
  value: DraftValue | undefined
  /** 確定した値(無ければ undefined。未確定の値と並べて見せる) */
  confirmed: DraftValue | undefined
  /** まだ確定していない */
  pending: boolean
  /** いまは効かない(選んでいないトリガーの値) */
  inactive: boolean
}

export class PanelModel extends CommandRunner {
  section: PanelSection = 'settings'
  selected: string | null = null
  private readonly _drafts: Record<FieldSection, Map<string, DraftValue>> = {
    settings: new Map(),
    alarms: new Map()
  }
  private _settings: Record<string, unknown> = {}
  private _limits: Record<string, number> = {}
  private _syncKey = ''

  constructor(
    private readonly _spec: SettingsSpec,
    send: SendCommand
  ) {
    super(send)
  }

  /** 確定した設定と上下限を受け取る(フレームごと。変わったときだけ描き直しを知らせる) */
  sync(view: Pick<View, 'settings' | 'alarm_limits'>): void {
    const key = JSON.stringify([view.settings, view.alarm_limits])
    if (key === this._syncKey) return
    this._syncKey = key
    this._settings = view.settings
    this._limits = view.alarm_limits
    this._changed()
  }

  get confirmedMode(): VentMode {
    return (this._settings['mode'] as VentMode | undefined) ?? 'VCV'
  }

  /** 調整中のモード(変えていなければ確定したモード) */
  get mode(): VentMode {
    return (this._drafts.settings.get('mode') as VentMode | undefined) ?? this.confirmedMode
  }

  private _current(field: string): DraftValue | undefined {
    return this._drafts.settings.get(field) ?? (this._settings[field] as DraftValue | undefined)
  }

  private _item(spec: FieldSpec, section: FieldSection): PanelItem {
    const draft = this._drafts[section].get(spec.field)
    const confirmed =
      section === 'settings'
        ? (this._settings[spec.field] as DraftValue | undefined)
        : this._limits[spec.field]
    const trigger = this._current('trigger_type')
    const inactive =
      (spec.field === 'flow_trigger_mlpm' && trigger !== 'flow') ||
      (spec.field === 'pressure_trigger_ccm' && trigger !== 'pressure')
    return { spec, value: draft ?? confirmed, confirmed, pending: draft !== undefined, inactive }
  }

  /** いまの区画の項目(設定はモード → そのモードの項目。NPPV は型で出し分ける) */
  items(section: PanelSection = this.section): PanelItem[] {
    if (section === 'actions') return []
    if (section === 'alarms') return this._spec.alarm_limits.map(s => this._item(s, 'alarms'))
    const modeSpec: FieldSpec = {
      kind: 'choice',
      field: 'mode',
      options: modeOptions(this._spec, this.confirmedMode)
    }
    const nppvType = String(this._current('nppv_type') ?? '')
    const fields = visibleFields(this._spec, this.mode, nppvType)
    return [modeSpec, ...fields].map(s => this._item(s, 'settings'))
  }

  selectedItem(): PanelItem | null {
    return this.items().find(item => item.spec.field === this.selected) ?? null
  }

  /** 「設定」か「アラーム」の区画を開いている(呼吸器の波形を低くし、パネルを広く使う。layout.ts の open) */
  get open(): boolean {
    return this.section !== 'actions'
  }

  /**
   * 「設定」の見せ方: 絵(模式の波形の各部分に設定を置く)か一覧(グループのタイル)。既定は絵(2026-12-15 オーナー決定。
   * PC もスマホも切り替えられる)。配置を作り直しても残るように、ここで持つ
   */
  settingsView: SectionView = 'diagram'
  /**
   * 「アラーム」の見せ方: 一覧(縦のバー)か絵(上下限を模式の波形に重ねる。2026-12-15 オーナー決定)。
   * 既定は一覧(縦のバーはオーナーの指示で作った形なので、それを先に出す)
   */
  alarmsView: SectionView = 'list'

  /** いまの区画の見せ方(操作の区画は一覧) */
  get sectionView(): SectionView {
    if (this.section === 'settings') return this.settingsView
    if (this.section === 'alarms') return this.alarmsView
    return 'list'
  }

  /** いまの区画の見せ方を替える */
  setSectionView(view: SectionView): void {
    if (view === this.sectionView || this.section === 'actions') return
    if (this.section === 'settings') this.settingsView = view
    else this.alarmsView = view
    this._changed()
  }

  /** パネルが見えていない(スマホで「操作」以外のタブ)かを呼ぶ側が教える(上の段のボタンの振る舞いに使う) */
  panelHidden: (() => boolean) | null = null
  private readonly _revealListeners = new Set<() => void>()

  /** 上の段のボタンで区画を開いたとき(スマホは「操作」のタブへ切り替える) */
  onReveal(listener: () => void): () => void {
    this._revealListeners.add(listener)
    return () => this._revealListeners.delete(listener)
  }

  /**
   * 呼吸器の画面の上の段の「設定」「アラーム」(2026-12-15 オーナー指示で消音の左へ移した)。
   * 見えている区画をもう一度押すと閉じる。それ以外は開いて、見える所に出すよう知らせる
   */
  pressSection(section: FieldSection): void {
    const hidden = this.panelHidden?.() ?? false
    if (!hidden && this.section === section) {
      this.setSection('actions')
      return
    }
    this.setSection(section)
    this._revealListeners.forEach(listener => listener())
  }

  setSection(section: PanelSection): void {
    if (section === this.section) return
    this.section = section
    this.selected = null
    this._changed()
  }

  /** 項目を選ぶ(null で選ぶのをやめる。調整した値は確定か取り消しまで残す) */
  select(field: string | null): void {
    this.selected = field
    this.error = null
    this._changed()
  }

  /** 選んでいる項目を調整する(刻みに合わせ範囲に収める。確定した値に戻したら未確定から外す) */
  setValue(value: DraftValue): void {
    const item = this.selectedItem()
    if (!item) return
    const spec = item.spec
    let next: DraftValue = value
    if (spec.kind === 'number') next = snapToStep(spec, Number(value))
    else if (!spec.options.includes(String(value))) return
    if (this.section === 'actions') return
    const draft = this._drafts[this.section]
    const confirmed =
      this.section === 'settings' ? this._settings[spec.field] : this._limits[spec.field]
    if (next === confirmed) draft.delete(spec.field)
    else draft.set(spec.field, next)
    this.error = null
    this._changed()
  }

  /** 刻み 1 つ分(数値)か、次の選択肢(選ぶ項目)へ */
  bump(direction: 1 | -1): void {
    const item = this.selectedItem()
    if (!item) return
    const spec = item.spec
    if (spec.kind === 'number') {
      const base = typeof item.value === 'number' ? item.value : spec.zero_off ? 0 : spec.min
      this.setValue(base + direction * spec.step)
    } else {
      const index = spec.options.indexOf(String(item.value))
      const next = spec.options[(index + direction + spec.options.length) % spec.options.length]
      if (next !== undefined) this.setValue(next)
    }
  }

  pendingCount(section: PanelSection = this.section): number {
    return section === 'actions' ? 0 : this._drafts[section].size
  }

  /** いまの区画(か section)の確定で送る操作(調整が無ければ null) */
  command(section: PanelSection = this.section): Command | null {
    if (section === 'actions') return null
    const draft = this._drafts[section]
    if (draft.size === 0) return null
    if (section === 'alarms') {
      // 上下限の下書きは数値だけ(setValue が範囲と刻みに合わせた値)。型の索引の形の都合で Command に寄せる
      return { type: 'set_alarm_limits', ...Object.fromEntries(draft) } as Command
    }
    const shown = new Set(this.items('settings').map(item => item.spec.field))
    const changes = [...draft].filter(([field]) => shown.has(field))
    return { type: 'set_settings', ...Object.fromEntries(changes) }
  }

  /**
   * いまの区画を確定する。受け付けられても、エラーでも、送った区画の調整は捨てる(エラーなら理由を残し、設定は元のまま)。
   * ほかの区画の調整は残す。送る区画は await の前に決める(待つ間に区画が変わっても、送った区画の調整を捨てる)
   */
  async confirm(): Promise<boolean> {
    const section = this.section
    if (section === 'actions') return false
    const command = this.command(section)
    if (!command) return false
    const ok = await this._run(command)
    this._drafts[section].clear()
    this.selected = null
    this._changed()
    return ok
  }

  /** いまの区画の調整を取り消す(ほかの区画の調整は残す) */
  cancel(): void {
    if (this.section !== 'actions') this._drafts[this.section].clear()
    this.selected = null
    this.error = null
    this._changed()
  }
}
