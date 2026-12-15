//! 途中の出来事の実行(docs/models/ventilator.md「途中の出来事」)。
//!
//! 出来事ごとに「待っている → 起きている → 対応した」の段階と、整数の刻みを持つ。毎刻み、力学の前に進め
//! (`Incidents::advance`)、起きている出来事から整数の `Modifiers`・`PatientMods` を作る(`Incidents::modifiers`)。
//!
//! - 時刻のずれ・回路の水の振幅と位相・痰の揺れの位相は、`Sim::new` で、出来事用の乱数から症例の順に引いておく
//!   (起きる順番や操作の時刻で、引く値が変わらないように)。
//! - 対応(直す・吸引)した出来事は、それ以上は効かない。痰だけは「吸引の後」の値が残る。
//! - 診断の名前(出来事の種類)は、プレイ中の画面に出さない。解説用の口(`finish` の後)でだけ読む。

pub mod config;

use serde::Serialize;

use crate::hash::Fnv;
use crate::modifiers::{Modifiers, PERMIL, PatientMods, Wobble, lerp};
use crate::rng::Rng;
use crate::scenario::{LeakConfig, Scenario, Side, Site};
use config::{Change, EventConfig, MAINSTEM_RESISTANCE_PCT, SPUTUM_FREQ_DHZ, TriggerConfig};

/// 出来事用の乱数の seed に混ぜる値(吸気努力のゆらぎの乱数と、別の列にする)
const EVENT_RNG_SALT: u64 = 0x9e37_79b9_7f4a_7c15;
/// 回路の水の振幅のゆらぎ(千分率。± 10 %)
const WATER_AMPLITUDE_JITTER_PERMIL: u32 = 100;

/// 出来事の段階
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Stage {
    /// まだ起きていない
    Waiting,
    /// 起きている
    Active,
    /// 対応した(直した・吸引した)。痰は「吸引の後」の値が残る
    Resolved,
}

impl Stage {
    fn code(self) -> u64 {
        match self {
            Stage::Waiting => 0,
            Stage::Active => 1,
            Stage::Resolved => 2,
        }
    }
}

/// 1 つの出来事の実行の状態
#[derive(Clone, Debug)]
pub struct Incident {
    pub config: EventConfig,
    pub stage: Stage,
    /// 起きる予定の刻み(通しの刻み)。決まっていなければ無い(ほかの出来事・ピーク圧を待っている)
    due_clock: Option<u64>,
    /// 起きた刻み・対応した刻み(通しの刻み)
    pub started_clock: Option<u64>,
    pub resolved_clock: Option<u64>,
    /// 点検で異常を見つけた最初の刻み・正しく報告した最初の刻み(通しの刻み。指標用)
    pub found_clock: Option<u64>,
    pub reported_clock: Option<u64>,
    /// 回路の水・痰の揺れ(`Sim::new` で引いた値)
    wobble: Option<Wobble>,
}

impl Incident {
    /// 進み(千分率)。起きていなければ 0
    fn progress_permil(&self, clock: u64) -> u32 {
        let Some(started) = self.started_clock else {
            return 0;
        };
        let ramp_ms = u64::from(self.config.ramp_ms());
        if ramp_ms == 0 || matches!(self.config.trigger, TriggerConfig::Initial {}) {
            return PERMIL;
        }
        let elapsed = clock.saturating_sub(started).min(ramp_ms);
        u32::try_from(elapsed * u64::from(PERMIL) / ramp_ms).unwrap_or(PERMIL)
    }

    /// 起きている・対応した、のどちらか
    pub fn started(&self) -> bool {
        self.stage != Stage::Waiting
    }

    /// 起きていて、まだ対応していない
    pub fn active(&self) -> bool {
        self.stage == Stage::Active
    }
}

/// 千分率の倍率を掛ける(u64 で計算して、u32 に収める)
fn scale(value: u32, factor_permil: u32) -> u32 {
    let scaled = u64::from(value) * u64::from(factor_permil) / u64::from(PERMIL);
    u32::try_from(scaled).unwrap_or(u32::MAX)
}

fn lerp_u32(from: u32, to: u32, progress_permil: u32) -> u32 {
    u32::try_from(lerp(from.into(), to.into(), progress_permil).max(0)).unwrap_or(u32::MAX)
}

/// リークを足す(係数は足し、指数は先にあった方)
fn add_leak(current: Option<LeakConfig>, k_clpm: u32, n_centi: u32) -> Option<LeakConfig> {
    if k_clpm == 0 {
        return current;
    }
    Some(match current {
        Some(leak) => LeakConfig {
            k_clpm: leak.k_clpm.saturating_add(k_clpm),
            n_centi: leak.n_centi,
        },
        None => LeakConfig { k_clpm, n_centi },
    })
}

/// 出来事の全体と、症例に書いた静的なリークを直したか
#[derive(Clone, Debug)]
pub struct Incidents {
    pub list: Vec<Incident>,
    /// 症例に書いたカフ漏れ(`tube.cuff_leak`)を、カフ圧を直して止めた
    static_cuff_fixed: bool,
    /// 症例に書いた回路のリーク(`circuit.leak`)を、その箇所を直して止めた
    static_circuit_fixed: bool,
    /// 症例のままの値
    base: Modifiers,
    base_patient: PatientMods,
    /// 症例の `circuit.leak_site`・チューブの `Deff`(µm)
    static_leak_site: Site,
    base_deff_um: u32,
    /// 刻み 0 の通しの刻みの見込み(準備の時間の長さ)。時刻の出来事と、始めからの出来事を指す `after_event` の起点。
    /// 準備を延ばすと `shift_time_triggers` で一緒にずらす
    origin_clock: u64,
}

/// 予定の起点が刻み 0 の出来事か(時刻の出来事と、始めからの出来事の後に起きる出来事)
fn timed_from_origin(trigger: &TriggerConfig, earlier: &[Incident]) -> bool {
    match trigger {
        TriggerConfig::Time { .. } => true,
        TriggerConfig::AfterEvent { event, .. } => earlier
            .iter()
            .find(|other| other.config.id == *event)
            .is_some_and(|other| matches!(other.config.trigger, TriggerConfig::Initial {})),
        _ => false,
    }
}

impl Incidents {
    /// 検査を通った症例から作る。時刻のずれと揺れの値を、ここで引く
    pub fn from_scenario(scenario: &Scenario, seed: u64, warmup_ticks: u64) -> Self {
        let mut rng = Rng::new(seed ^ EVENT_RNG_SALT);
        let base = Modifiers::base(scenario);
        let list = scenario
            .events
            .iter()
            .map(|config| {
                let due_clock = match config.trigger {
                    TriggerConfig::Initial {} => Some(0),
                    TriggerConfig::Time { at_ms, jitter_ms } => {
                        let offset = if jitter_ms == 0 {
                            0
                        } else {
                            i64::from(rng.below(2 * jitter_ms + 1)) - i64::from(jitter_ms)
                        };
                        let at = (i64::from(at_ms) + offset).max(0);
                        Some(warmup_ticks + u64::try_from(at).unwrap_or(0))
                    }
                    _ => None,
                };
                let wobble = match config.change {
                    Change::CircuitWater {
                        amplitude_mlpm,
                        freq_dhz,
                        ..
                    } => {
                        let width = WATER_AMPLITUDE_JITTER_PERMIL;
                        let jitter = rng.below(2 * width + 1);
                        Some(Wobble {
                            amp_mlpm: scale(amplitude_mlpm, PERMIL - width + jitter),
                            freq_dhz,
                            phase_permil: rng.below(PERMIL),
                        })
                    }
                    Change::Secretions { wobble_mlpm, .. } => Some(Wobble {
                        amp_mlpm: wobble_mlpm,
                        freq_dhz: SPUTUM_FREQ_DHZ,
                        phase_permil: rng.below(PERMIL),
                    }),
                    _ => None,
                };
                Incident {
                    config: config.clone(),
                    stage: Stage::Waiting,
                    due_clock,
                    started_clock: None,
                    resolved_clock: None,
                    found_clock: None,
                    reported_clock: None,
                    wobble,
                }
            })
            .collect();
        Incidents {
            list,
            static_cuff_fixed: false,
            static_circuit_fixed: false,
            base,
            base_patient: PatientMods::base(scenario),
            static_leak_site: scenario.circuit.leak_site,
            base_deff_um: base.deff_um,
            origin_clock: warmup_ticks,
        }
    }

    /// 予定の刻みに来た出来事を起こす。起きた出来事の番号を返す。
    /// ほかの出来事を待つ出来事は、待っている出来事が起きた・対応した刻みから予定を決める(先に書いたものだけを指す)。
    /// 始めからの出来事(準備の時間の前から起きている)を指す `after_event` は、刻み 0 から `delay_ms` 後にする
    /// (準備の時間の中で起きないように)
    pub fn advance(&mut self, clock: u64) -> Vec<usize> {
        let mut started = Vec::new();
        let origin = self.origin_clock;
        for index in 0..self.list.len() {
            if self.list[index].stage == Stage::Waiting && self.list[index].due_clock.is_none() {
                let due = match &self.list[index].config.trigger {
                    TriggerConfig::AfterEvent { event, delay_ms } => self.list[..index]
                        .iter()
                        .find(|other| other.config.id == *event)
                        .and_then(|other| match other.config.trigger {
                            TriggerConfig::Initial {} => other.started_clock.map(|_| origin),
                            _ => other.started_clock,
                        })
                        .map(|at| at + u64::from(*delay_ms)),
                    TriggerConfig::AfterResolved { event, delay_ms } => self.list[..index]
                        .iter()
                        .find(|other| other.config.id == *event)
                        .and_then(|other| other.resolved_clock)
                        .map(|at| at + u64::from(*delay_ms)),
                    _ => None,
                };
                self.list[index].due_clock = due;
            }
            let incident = &mut self.list[index];
            if incident.stage == Stage::Waiting
                && incident.due_clock.is_some_and(|due| due <= clock)
            {
                incident.stage = Stage::Active;
                incident.started_clock = Some(clock);
                started.push(index);
            }
        }
        started
    }

    /// まだ起きていない出来事を、もう起こさない(終えた後の先読み用。同じ設定のまま先へ進めるため)
    pub fn freeze_pending(&mut self) {
        for incident in &mut self.list {
            if incident.stage == Stage::Waiting {
                incident.due_clock = Some(u64::MAX);
            }
        }
    }

    /// 刻み 0 を起点にする、まだ起きていない出来事(時刻の出来事と、始めからの出来事を指す `after_event`)の予定を
    /// `delta_ms` ずらす(準備の時間を延ばすときに、刻み 0 の起点を付け替える)
    pub fn shift_time_triggers(&mut self, delta_ms: i64) {
        self.origin_clock = self.origin_clock.saturating_add_signed(delta_ms);
        for index in 0..self.list.len() {
            let (earlier, rest) = self.list.split_at_mut(index);
            let incident = &mut rest[0];
            if incident.stage == Stage::Waiting
                && timed_from_origin(&incident.config.trigger, earlier)
                && let Some(due) = incident.due_clock
            {
                incident.due_clock = Some(due.saturating_add_signed(delta_ms));
            }
        }
    }

    /// 起きていて、まだ `ramp_ms` の途中の出来事がある(係数が時刻で変わっている)
    pub fn ramping(&self, clock: u64) -> bool {
        self.list
            .iter()
            .any(|incident| incident.active() && incident.progress_permil(clock) < PERMIL)
    }

    /// 呼吸が終わった(通しの刻み `clock`・ピーク圧 `peak_ccm`)。ピーク圧を待つ出来事の予定を決める
    pub fn on_breath_end(&mut self, clock: u64, peak_ccm: i32) {
        for incident in &mut self.list {
            if let TriggerConfig::PeakAtLeast {
                peak_ccm: threshold,
            } = incident.config.trigger
                && incident.stage == Stage::Waiting
                && incident.due_clock.is_none()
                && peak_ccm >= threshold
            {
                incident.due_clock = Some(clock);
            }
        }
    }

    /// 箇所 `site` を直す。止まったもの(起きていた出来事か、症例に書いた静的なリーク)があれば true
    pub fn fix(
        &mut self,
        clock: u64,
        site: Site,
        has_static_cuff: bool,
        has_static_circuit: bool,
    ) -> bool {
        let mut changed = false;
        for incident in &mut self.list {
            if incident.active() && incident.config.change.fix_site() == Some(site) {
                incident.stage = Stage::Resolved;
                incident.resolved_clock = Some(clock);
                changed = true;
            }
        }
        if site == Site::CuffPilot && has_static_cuff && !self.static_cuff_fixed {
            self.static_cuff_fixed = true;
            changed = true;
        }
        if site == self.static_leak_site && has_static_circuit && !self.static_circuit_fixed {
            self.static_circuit_fixed = true;
            changed = true;
        }
        changed
    }

    /// 気管吸引で痰を取る(起きている痰の出来事を、対応したにする)
    pub fn suction(&mut self, clock: u64) {
        for incident in &mut self.list {
            if incident.active() && matches!(incident.config.change, Change::Secretions { .. }) {
                incident.stage = Stage::Resolved;
                incident.resolved_clock = Some(clock);
            }
        }
    }

    /// 酸素の配管が外れている(起きていて、まだつなぎ直していない)
    pub fn o2_supply_lost(&self) -> bool {
        self.active_changes()
            .any(|change| matches!(change, Change::GasSupplyLoss {}))
    }

    /// 停電している(起きていて、まだ非常用のコンセントにつないでいない): (始まった刻み, バッテリーで動ける秒数)
    pub fn power_failure(&self) -> Option<(u64, u32)> {
        self.list
            .iter()
            .filter(|incident| incident.active())
            .find_map(|incident| match incident.config.change {
                Change::PowerFailure { battery_s } => {
                    incident.started_clock.map(|clock| (clock, battery_s))
                }
                _ => None,
            })
    }

    /// 起きていて、対応していない出来事のうち、条件に合うもの
    pub fn active_changes(&self) -> impl Iterator<Item = &Change> {
        self.list
            .iter()
            .filter(|incident| incident.active())
            .map(|incident| &incident.config.change)
    }

    /// 起きていて直していない回路の水の、箇所と進み(千分率。`ramp_ms` が 0 なら 1000)。画面の見た目用
    pub fn water_progress(&self, clock: u64) -> Vec<(Site, u32)> {
        self.list
            .iter()
            .filter(|incident| incident.active())
            .filter_map(|incident| match incident.config.change {
                Change::CircuitWater { site, .. } => Some((site, incident.progress_permil(clock))),
                _ => None,
            })
            .collect()
    }

    /// 回路外れ(Y ピースとチューブの接続)が起きていて、つなぎ直していない
    pub fn disconnected(&self) -> bool {
        self.active_changes()
            .any(|change| matches!(change, Change::Disconnection {}))
    }

    /// 症例に書いたカフ漏れが、まだ止まっていない
    pub fn static_cuff_leaking(&self) -> bool {
        self.base.cuff_leak.is_some() && !self.static_cuff_fixed
    }

    /// 症例に書いた回路のリークが、まだ止まっていない(箇所も返す)
    pub fn static_circuit_leaking(&self) -> Option<Site> {
        (self.base.circuit_leak.is_some() && !self.static_circuit_fixed)
            .then_some(self.static_leak_site)
    }

    /// いまの出来事から、力学と患者に効く値を作る
    pub fn modifiers(&self, clock: u64) -> (Modifiers, PatientMods) {
        let mut m = self.base;
        let mut p = self.base_patient;
        if self.static_cuff_fixed {
            m.cuff_leak = None;
        }
        if self.static_circuit_fixed {
            m.circuit_leak = None;
        }
        for incident in &self.list {
            if incident.stage == Stage::Waiting {
                continue;
            }
            let resolved = incident.stage == Stage::Resolved;
            let progress = incident.progress_permil(clock);
            match incident.config.change {
                Change::Secretions {
                    deff_dmm,
                    resistance_pct,
                    after_suction,
                    ..
                } => {
                    let (deff_um, resistance_permil, wobble) = if resolved {
                        (
                            after_suction
                                .deff_dmm
                                .map_or(self.base_deff_um, |dmm| dmm * 100),
                            after_suction.resistance_pct * 10,
                            None,
                        )
                    } else {
                        (
                            lerp_u32(self.base_deff_um, deff_dmm * 100, progress),
                            lerp_u32(PERMIL, resistance_pct * 10, progress),
                            incident.wobble.map(|w| Wobble {
                                amp_mlpm: scale(w.amp_mlpm, progress),
                                ..w
                            }),
                        )
                    };
                    m.deff_um = m.deff_um.min(deff_um);
                    for airway in &mut m.airway_permil {
                        *airway = scale(*airway, resistance_permil);
                    }
                    if wobble.is_some() {
                        m.sputum = wobble;
                    }
                }
                _ if resolved => {}
                // 電源とガスの供給は、力学の係数を変えない(機械と酸素濃度は engine が見る)
                Change::GasSupplyLoss {} | Change::PowerFailure { .. } => {}
                Change::Misconnection { deff_dmm } => {
                    m.deff_um =
                        m.deff_um
                            .min(lerp_u32(self.base_deff_um, deff_dmm * 100, progress));
                }
                Change::Bronchospasm {
                    resistance_pct,
                    q0_pct,
                    g_pct,
                } => {
                    let factor = lerp_u32(PERMIL, resistance_pct * 10, progress);
                    for airway in &mut m.airway_permil {
                        *airway = scale(*airway, factor);
                    }
                    if let Some(q0_pct) = q0_pct {
                        m.q0_permil = scale(m.q0_permil, lerp_u32(PERMIL, q0_pct * 10, progress));
                    }
                    if let Some(g_pct) = g_pct {
                        m.g_permil = scale(m.g_permil, lerp_u32(PERMIL, g_pct * 10, progress));
                    }
                }
                Change::MainstemIntubation { .. } => {
                    let factor = lerp_u32(PERMIL, MAINSTEM_RESISTANCE_PCT * 10, progress);
                    let left = Side::Left.index();
                    m.airway_permil[left] = scale(m.airway_permil[left], factor);
                }
                Change::TensionPneumothorax {
                    side,
                    gpx_ul_per_s_cmh2o,
                } => {
                    let gpx = &mut m.gpx_ul_per_s_cmh2o[side.index()];
                    *gpx = gpx.saturating_add(lerp_u32(0, gpx_ul_per_s_cmh2o, progress));
                }
                Change::CuffLeak {
                    k_clpm, n_centi, ..
                } => {
                    m.cuff_leak = add_leak(m.cuff_leak, lerp_u32(0, k_clpm, progress), n_centi);
                }
                Change::CircuitLeak {
                    k_clpm, n_centi, ..
                } => {
                    m.circuit_leak =
                        add_leak(m.circuit_leak, lerp_u32(0, k_clpm, progress), n_centi);
                }
                Change::Disconnection {} => m.disconnected = true,
                Change::MaskLeak { k_clpm, n_centi } => {
                    m.mask_leak = add_leak(m.mask_leak, lerp_u32(0, k_clpm, progress), n_centi);
                }
                Change::CircuitWater { .. } => {
                    m.water = incident.wobble.map(|w| Wobble {
                        amp_mlpm: scale(w.amp_mlpm, progress),
                        ..w
                    });
                }
                Change::HmeClog { rhme_cres, .. } => {
                    m.rhme_cres =
                        m.rhme_cres
                            .max(lerp_u32(self.base.rhme_cres, rhme_cres, progress));
                }
                Change::FilterClog { rexv_cres } => {
                    m.rexv_cres =
                        m.rexv_cres
                            .max(lerp_u32(self.base.rexv_cres, rexv_cres, progress));
                }
                Change::PatientChange {
                    sigma_pct,
                    d0_pct,
                    pmus1_ccm,
                    lung_b_pct,
                    chest_compliance_pct,
                    vco2_pct,
                } => {
                    // 後に書いた変化は、前の値から引き継ぐ
                    if let Some(pct) = sigma_pct {
                        p.sigma_permil = lerp_u32(p.sigma_permil, pct * 10, progress);
                    }
                    if let Some(pct) = d0_pct {
                        p.d0_permil =
                            i32::try_from(lerp(p.d0_permil.into(), i64::from(pct) * 10, progress))
                                .unwrap_or(0);
                    }
                    if let Some(ccm) = pmus1_ccm {
                        p.pmus1_ccm = lerp_u32(p.pmus1_ccm, ccm, progress);
                    }
                    if let Some(pct) = lung_b_pct {
                        m.lung_b_permil = lerp_u32(m.lung_b_permil, pct * 10, progress);
                    }
                    if let Some(pct) = chest_compliance_pct {
                        m.chest_compliance_permil =
                            lerp_u32(m.chest_compliance_permil, pct * 10, progress);
                    }
                    if let Some(pct) = vco2_pct {
                        p.vco2_permil = lerp_u32(p.vco2_permil, pct * 10, progress);
                    }
                }
            }
        }
        (m, p)
    }

    /// 片肺挿管で、チューブが深く入っている長さ(mm。起きていなければ 0)
    pub fn tube_advance_mm(&self) -> u32 {
        self.active_changes()
            .map(|change| match change {
                Change::MainstemIntubation { advance_mm } => *advance_mm,
                _ => 0,
            })
            .max()
            .unwrap_or(0)
    }

    /// 漏れているカフの圧(0.01 cmH2O)。カフ漏れが起きていなければ無い
    pub fn leaking_cuff_ccm(&self) -> Option<u32> {
        self.active_changes().find_map(|change| match change {
            Change::CuffLeak { cuff_ccm, .. } => Some(*cuff_ccm),
            _ => None,
        })
    }

    pub fn hash_into(&self, h: &mut Fnv) {
        h.write_u64(self.list.len() as u64);
        for incident in &self.list {
            h.write_u64(incident.stage.code());
            h.write_opt(incident.due_clock);
            h.write_opt(incident.started_clock);
            h.write_opt(incident.resolved_clock);
            h.write_opt(incident.found_clock);
            h.write_opt(incident.reported_clock);
            h.write_bool(incident.wobble.is_some());
            if let Some(w) = incident.wobble {
                h.write_u64(w.amp_mlpm.into());
                h.write_u64(w.freq_dhz.into());
                h.write_u64(w.phase_permil.into());
            }
        }
        h.write_bool(self.static_cuff_fixed);
        h.write_bool(self.static_circuit_fixed);
    }
}
