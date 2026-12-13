//! 操作者が行う測定: 吸気ホールド・呼気ホールド・P0.1(docs/models/ventilator.md「測定値」)。
//!
//! - **吸気ホールド**: ボタンを押している間、次の吸気の終わりで両方の弁を閉じる。終わりの圧がプラトー圧。
//!   静的コンプライアンス・吸気抵抗(矩形の量規定だけ)・駆動圧も、ここから出す。
//! - **呼気ホールド**: ボタンを押している間、次の吸気が始まるはずの刻みで両方の弁を閉じる(その吸気は、ホールドが終わってから始める)。
//!   終わりの圧が総 PEEP、設定の PEEP を引いた値が内因性 PEEP。
//! - **P0.1**: 呼気の流量が 2 L/min を下回ってから両方の弁を閉じ、圧が PEEP − 0.5 cmH2O に下がった刻みから 100 ms の間の圧の下がり。
//!
//! ホールドは、ボタンを離すか、12 秒で終わる。ホールドの間(始めの 0.3 秒を除く)に圧が 1 cmH2O 以上揺れたら、
//! 「圧が安定しない」の印(`unstable`)を付ける(患者が力を入れている・漏れている。機械には区別がつかない。値は当てにならない)。
//! 揺れの幅(`swing_ccm`)も結果に入れる(Y ピースをふさいだリークテストでは、これが圧の下がり)。
//!
//! 状態は整数だけ(刻みと、整数の圧の測定値)。判定も整数だけで決める。

use serde::Serialize;

use super::{CycledBy, Started};
use crate::hash::Fnv;

/// ホールドの長さの上限(ms)
pub const HOLD_MAX_MS: u64 = 12_000;
/// 「圧が安定しない」の印を付ける、ホールドの間の圧の揺れ(0.01 cmH2O)
pub const UNSTABLE_SWING_CCM: i32 = 100;
/// ホールドの始めの、圧が落ち着くまでの時間(ms)。この間の圧は、揺れに入れない
/// (弁を閉じた直後は、気道抵抗の分の圧が抜ける・内因性 PEEP の分の圧が上がる)
pub const SETTLE_MS: u64 = 300;
/// P0.1: 弁を閉じ始める、呼気の流量の上限(mL/min)
pub const P01_FLOW_MLPM: i32 = 2000;
/// P0.1: 測り始める圧(PEEP からの低さ。0.01 cmH2O)
pub const P01_BELOW_PEEP_CCM: i32 = 50;
/// P0.1: 測る時間(ms)
pub const P01_WINDOW_MS: u64 = 100;
/// P0.1: 「測れない」とするまでの時間(ms)
pub const P01_TIMEOUT_MS: u64 = 10_000;

/// ホールドの間の圧の揺れ(始めの 0.3 秒を除く)
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Swing {
    /// 見た圧の最低と最高(0.01 cmH2O)。まだ見ていなければ無い
    range_ccm: Option<(i32, i32)>,
}

impl Swing {
    /// ホールドが始まってから `since_ms` の刻みの圧を見る
    pub fn observe(&mut self, since_ms: u64, py_ccm: i32) {
        if since_ms <= SETTLE_MS {
            return;
        }
        self.range_ccm = Some(match self.range_ccm {
            Some((low, high)) => (low.min(py_ccm), high.max(py_ccm)),
            None => (py_ccm, py_ccm),
        });
    }

    /// 圧が 1 cmH2O 以上揺れたか(圧が安定しない)
    pub fn unstable(&self) -> bool {
        self.swing_ccm() >= UNSTABLE_SWING_CCM
    }

    /// 揺れの幅: 見た圧の最高 − 最低(0.01 cmH2O)。まだ見ていなければ 0
    pub fn swing_ccm(&self) -> i32 {
        self.range_ccm.map_or(0, |(low, high)| high - low)
    }

    fn hash_into(&self, h: &mut Fnv) {
        h.write_bool(self.range_ccm.is_some());
        if let Some((low, high)) = self.range_ccm {
            h.write_u64(i64::from(low) as u64);
            h.write_u64(i64::from(high) as u64);
        }
    }
}

/// 進んでいる測定
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Maneuver {
    #[default]
    None,
    /// 吸気ホールドのボタンが押されている(次の吸気の終わりを待っている)
    InspHoldArmed,
    /// 吸気ホールドの途中(両方の弁を閉じている。相は吸気のまま)
    InspHold {
        start_tick: u64,
        swing: Swing,
        /// ホールドの前に決まっていた、吸気の終わり方
        cycled_by: CycledBy,
        /// ボタンを離した(次の刻みの測定値で締める)
        released: bool,
    },
    /// 呼気ホールドのボタンが押されている(次の吸気の始まりを待っている)
    ExpHoldArmed,
    /// 呼気ホールドの途中(両方の弁を閉じている。相は呼気のまま)
    ExpHold {
        start_tick: u64,
        swing: Swing,
        /// ホールドが終わってから始める吸気
        deferred: Started,
        released: bool,
    },
    /// P0.1: 呼気の流量が 2 L/min を下回るのを待っている
    P01Waiting { since_tick: u64 },
    /// P0.1: 両方の弁を閉じている。`drop` は、圧が PEEP − 0.5 cmH2O に下がった刻みと、その圧(0.01 cmH2O)
    P01Occluded {
        start_tick: u64,
        drop: Option<(u64, i32)>,
    },
}

/// 画面に出す、進んでいる測定の種類(待っている間も含む)
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ManeuverKind {
    InspHold,
    ExpHold,
    P01,
}

impl Maneuver {
    pub fn kind(&self) -> Option<ManeuverKind> {
        match self {
            Maneuver::None => None,
            Maneuver::InspHoldArmed | Maneuver::InspHold { .. } => Some(ManeuverKind::InspHold),
            Maneuver::ExpHoldArmed | Maneuver::ExpHold { .. } => Some(ManeuverKind::ExpHold),
            Maneuver::P01Waiting { .. } | Maneuver::P01Occluded { .. } => Some(ManeuverKind::P01),
        }
    }

    /// 測定のために、両方の弁を閉じているか
    pub fn occluding(&self) -> bool {
        matches!(
            self,
            Maneuver::InspHold { .. } | Maneuver::ExpHold { .. } | Maneuver::P01Occluded { .. }
        )
    }

    pub fn hash_into(&self, h: &mut Fnv) {
        match self {
            Maneuver::None => h.write_u64(0),
            Maneuver::InspHoldArmed => h.write_u64(1),
            Maneuver::InspHold {
                start_tick,
                swing,
                cycled_by,
                released,
            } => {
                h.write_u64(2);
                h.write_u64(*start_tick);
                swing.hash_into(h);
                h.write_u64(cycled_by.code());
                h.write_bool(*released);
            }
            Maneuver::ExpHoldArmed => h.write_u64(3),
            Maneuver::ExpHold {
                start_tick,
                swing,
                deferred,
                released,
            } => {
                h.write_u64(4);
                h.write_u64(*start_tick);
                swing.hash_into(h);
                h.write_u64(deferred.kind.code());
                h.write_u64(deferred.trigger.code());
                h.write_u64(deferred.decided_tick);
                h.write_bool(*released);
            }
            Maneuver::P01Waiting { since_tick } => {
                h.write_u64(5);
                h.write_u64(*since_tick);
            }
            Maneuver::P01Occluded { start_tick, drop } => {
                h.write_u64(6);
                h.write_u64(*start_tick);
                h.write_bool(drop.is_some());
                if let Some((tick, py_ccm)) = drop {
                    h.write_u64(*tick);
                    h.write_u64(i64::from(*py_ccm) as u64);
                }
            }
        }
    }
}

/// 吸気ホールドの結果
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct InspHoldResult {
    /// プラトー圧: ホールドの終わりの圧(0.01 cmH2O)
    pub pplat_ccm: i32,
    /// 静的コンプライアンス: 吸気の 1 回換気量 ÷ (プラトー圧 − 総 PEEP)(µL/cmH2O)。分母が 0 以下なら無い
    pub cstat_ulpc: Option<u32>,
    /// 吸気抵抗: (ピーク圧 − プラトー圧) ÷ 流量の相の終わりの流量(0.01 cmH2O/(L/s))。矩形の量規定の吸気だけ
    pub rinsp_cres: Option<u32>,
    /// 駆動圧: プラトー圧 − 総 PEEP(0.01 cmH2O。総 PEEP を測っていなければ、設定の PEEP)
    pub driving_ccm: i32,
    /// 圧が安定しない(ホールドの間に、圧が 1 cmH2O 以上揺れた。患者の努力か、リーク)
    pub unstable: bool,
    /// ホールドの間(始めの 0.3 秒を除く)の圧の揺れの幅(0.01 cmH2O)。リークテストでは、圧の下がり
    pub swing_ccm: i32,
    /// この吸気で、吸気弁から送って呼気弁から出なかった正味の量(mL)。
    /// Y ピースをふさいでいれば、回路に入れた量(÷ 圧の上がり = 回路のコンプライアンス)
    pub delivered_ml: i32,
    /// ホールドの長さ(ms)
    pub hold_ms: u32,
}

/// 呼気ホールドの結果
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct ExpHoldResult {
    /// 総 PEEP: ホールドの終わりの圧(0.01 cmH2O)
    pub total_peep_ccm: i32,
    /// 内因性 PEEP: 総 PEEP − 設定の PEEP(0.01 cmH2O)
    pub intrinsic_peep_ccm: i32,
    /// 圧が安定しない(ホールドの間に、圧が 1 cmH2O 以上揺れた。患者の努力か、リーク)
    pub unstable: bool,
    /// ホールドの間(始めの 0.3 秒を除く)の圧の揺れの幅(0.01 cmH2O)
    pub swing_ccm: i32,
    /// ホールドの長さ(ms)
    pub hold_ms: u32,
}

/// `observe` が締めた測定の結果
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ManeuverResult {
    InspHold(InspHoldResult),
    ExpHold(ExpHoldResult),
    /// P0.1(0.01 cmH2O。正の値)。測れなければ無い
    P01(Option<i32>),
}

/// 操作者がホールドで測った値(最後に測った値。画面に出し続ける)
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub struct Measured {
    /// プラトー圧(0.01 cmH2O)
    pub pplat_ccm: Option<i32>,
    /// 静的コンプライアンス(µL/cmH2O)
    pub cstat_ulpc: Option<u32>,
    /// 吸気抵抗(0.01 cmH2O/(L/s))
    pub rinsp_cres: Option<u32>,
    /// 駆動圧(0.01 cmH2O)
    pub driving_ccm: Option<i32>,
    /// 総 PEEP(0.01 cmH2O)
    pub total_peep_ccm: Option<i32>,
    /// 内因性 PEEP(0.01 cmH2O)
    pub intrinsic_peep_ccm: Option<i32>,
    /// P0.1(0.01 cmH2O)
    pub p01_ccm: Option<i32>,
    /// 最後の吸気ホールドの「圧が安定しない」の印と、揺れの幅(0.01 cmH2O)。出来事 `insp_hold_result` と同じ値(表示用)
    pub insp_hold_unstable: Option<bool>,
    pub insp_hold_swing_ccm: Option<i32>,
    /// 最後の呼気ホールドの「圧が安定しない」の印と、揺れの幅(0.01 cmH2O)。出来事 `exp_hold_result` と同じ値(表示用)
    pub exp_hold_unstable: Option<bool>,
    pub exp_hold_swing_ccm: Option<i32>,
}

impl Measured {
    pub fn record(&mut self, result: &ManeuverResult) {
        match *result {
            ManeuverResult::InspHold(hold) => {
                self.pplat_ccm = Some(hold.pplat_ccm);
                self.cstat_ulpc = hold.cstat_ulpc;
                self.rinsp_cres = hold.rinsp_cres;
                self.driving_ccm = Some(hold.driving_ccm);
                self.insp_hold_unstable = Some(hold.unstable);
                self.insp_hold_swing_ccm = Some(hold.swing_ccm);
            }
            ManeuverResult::ExpHold(hold) => {
                self.total_peep_ccm = Some(hold.total_peep_ccm);
                self.intrinsic_peep_ccm = Some(hold.intrinsic_peep_ccm);
                self.exp_hold_unstable = Some(hold.unstable);
                self.exp_hold_swing_ccm = Some(hold.swing_ccm);
            }
            ManeuverResult::P01(p01_ccm) => self.p01_ccm = p01_ccm,
        }
    }

    /// 状態のハッシュ。安定しない印と揺れの幅は入れない(同じホールドの結果から決まる表示用の値。
    /// 入れると、画面の口を足しただけで前の版のハッシュが変わる)
    pub fn hash_into(&self, h: &mut Fnv) {
        let signed = |value: Option<i32>| value.map(|v| i64::from(v) as u64);
        h.write_opt(signed(self.pplat_ccm));
        h.write_opt(self.cstat_ulpc.map(u64::from));
        h.write_opt(self.rinsp_cres.map(u64::from));
        h.write_opt(signed(self.driving_ccm));
        h.write_opt(signed(self.total_peep_ccm));
        h.write_opt(signed(self.intrinsic_peep_ccm));
        h.write_opt(signed(self.p01_ccm));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 揺れは、始めの 0.3 秒を除いて見る。ちょうど 1 cmH2O から「圧が安定しない」
    #[test]
    fn swing_ignores_the_settling_time() {
        let mut swing = Swing::default();
        swing.observe(1, 3000);
        swing.observe(300, 2500);
        assert!(!swing.unstable());
        swing.observe(301, 2000);
        swing.observe(900, 2099);
        assert!(!swing.unstable());
        assert_eq!(swing.swing_ccm(), 99);
        swing.observe(1200, 1999);
        assert!(swing.unstable());
        assert_eq!(swing.swing_ccm(), 100);
        // 下がってから上がっても、同じ
        let mut swing = Swing::default();
        swing.observe(400, 500);
        swing.observe(500, 400);
        assert!(swing.unstable());
    }

    #[test]
    fn kinds_and_occlusion() {
        assert_eq!(Maneuver::None.kind(), None);
        assert_eq!(Maneuver::InspHoldArmed.kind(), Some(ManeuverKind::InspHold));
        assert_eq!(Maneuver::ExpHoldArmed.kind(), Some(ManeuverKind::ExpHold));
        let waiting = Maneuver::P01Waiting { since_tick: 3 };
        assert_eq!(waiting.kind(), Some(ManeuverKind::P01));
        assert!(!waiting.occluding() && !Maneuver::InspHoldArmed.occluding());
        let occluded = Maneuver::P01Occluded {
            start_tick: 5,
            drop: None,
        };
        assert!(occluded.occluding());
    }

    #[test]
    fn measured_keeps_the_last_values() {
        let mut measured = Measured::default();
        measured.record(&ManeuverResult::InspHold(InspHoldResult {
            pplat_ccm: 1420,
            cstat_ulpc: Some(50_000),
            rinsp_cres: Some(1200),
            driving_ccm: 920,
            unstable: false,
            swing_ccm: 3,
            delivered_ml: 450,
            hold_ms: 800,
        }));
        measured.record(&ManeuverResult::ExpHold(ExpHoldResult {
            total_peep_ccm: 900,
            intrinsic_peep_ccm: 400,
            unstable: false,
            swing_ccm: 2,
            hold_ms: 1000,
        }));
        measured.record(&ManeuverResult::P01(Some(370)));
        assert_eq!(
            measured,
            Measured {
                pplat_ccm: Some(1420),
                cstat_ulpc: Some(50_000),
                rinsp_cres: Some(1200),
                driving_ccm: Some(920),
                total_peep_ccm: Some(900),
                intrinsic_peep_ccm: Some(400),
                p01_ccm: Some(370),
                insp_hold_unstable: Some(false),
                insp_hold_swing_ccm: Some(3),
                exp_hold_unstable: Some(false),
                exp_hold_swing_ccm: Some(2),
            }
        );
        // 測れなかった P0.1 は、値を消す
        measured.record(&ManeuverResult::P01(None));
        assert_eq!(measured.p01_ccm, None);
    }
}
