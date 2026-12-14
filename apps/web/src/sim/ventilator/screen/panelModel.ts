/**
 * 操作パネルの状態(PixiJS に依らない。キャンバスと DOM の操作の両方が、これを通して操作する)。
 * 設定の変更は「選ぶ → 調整 → 確定」の 3 段階(複数社に共通の作法。docs/research/ventilator-ui.md)。
 * 確定まではコアに送らない。いくつかの項目を調整してから、まとめて 1 回で確定する(コアが設定の全体で制約を見るため)。
 * 項目・範囲・刻みはコアの settings_spec() から作る。コアがエラーで返したら、理由を残して調整を捨てる(設定は元のまま)。
 * 区画は「設定」「アラーム」「操作」(ホールド・P0.1。2026-12-14 オーナー指示)。スマホは 3 つのタブで切り替え、
 * PC は 3 つを 1 つの区画にまとめて並べる(項目を押すと、その項目の区画に切り替わる。selectIn)。
 * PC(combined)の「確定」「取消」は、設定とアラームの両方の調整をまとめて扱う(2026-12-14 決定)。スマホは区画ごと。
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

export interface PanelItem {
  spec: FieldSpec
  /** 調整中の値か、確定した値(無ければ undefined) */
  value: DraftValue | undefined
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
  /** PC の 1 つにまとめた区画(確定・取消・未確定の数が区画をまたぐ)。配置が変わったら setCombined で切り替える */
  combined = false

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
    return { spec, value: draft ?? confirmed, pending: draft !== undefined, inactive }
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

  setCombined(combined: boolean): void {
    if (combined === this.combined) return
    this.combined = combined
    this._changed()
  }

  setSection(section: PanelSection): void {
    if (section === this.section) return
    this.section = section
    this.selected = null
    this._changed()
  }

  /** 区画をまたいで項目を選ぶ(PC の 1 つにまとめた区画。ほかの区画の調整は残す) */
  selectIn(section: FieldSection, field: string): void {
    this.section = section
    this.select(this.selected === field ? null : field)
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

  /** 区画をまたいだ未確定の数 */
  pendingTotal(): number {
    return this._drafts.settings.size + this._drafts.alarms.size
  }

  /** 「確定」で送る未確定の数(PC は区画をまたいだ合計・スマホはいまの区画) */
  pendingToConfirm(): number {
    return this.combined ? this.pendingTotal() : this.pendingCount()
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
   * 確定する。受け付けられても、エラーでも、送った区画の調整は捨てる(エラーなら理由を残し、設定は元のまま)。
   * PC(combined)は設定 → アラームの順に送り、受け付けられなければそこで止める(送らなかった区画の調整は残す)。
   * 送る区画は await の前に決める(待つ間に区画が変わっても、送った区画の調整を捨てる)
   */
  async confirm(): Promise<boolean> {
    const sections: FieldSection[] = this.combined
      ? ['settings', 'alarms']
      : this.section === 'actions'
        ? []
        : [this.section]
    const jobs = sections
      .map(section => ({ section, command: this.command(section) }))
      .filter((job): job is { section: FieldSection; command: Command } => job.command !== null)
    if (jobs.length === 0) return false
    let ok = true
    for (const { section, command } of jobs) {
      ok = await this._run(command)
      this._drafts[section].clear()
      if (!ok) break
    }
    this.selected = null
    this._changed()
    return ok
  }

  /** 調整を取り消す(スマホはいまの区画・PC は設定とアラームの両方) */
  cancel(): void {
    if (this.combined) {
      this._drafts.settings.clear()
      this._drafts.alarms.clear()
    } else if (this.section !== 'actions') this._drafts[this.section].clear()
    this.selected = null
    this.error = null
    this._changed()
  }
}
