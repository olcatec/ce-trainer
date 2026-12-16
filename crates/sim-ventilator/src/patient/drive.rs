//! 呼吸の駆動(docs/models/ventilator.md「呼吸の駆動」)。
//!
//! ```text
//! D  = σ × clamp( 1 + kc · (PaCO2d − Pset) + kh · max(0, 90 − SpO2) / 10 + D0 ,  0 , Dmax )
//! 回数 = f0 × (0.5 + 0.5 · min(D + σ · kl · (1 − 含気), Dmax))、 Pk = min( Pmus1 × D , Pcap )
//! ```
//!
//! `D` が 0.05 以下の間は、努力を出さない。判定(出すか・いつ始めるか)は、`D` を 0.0001 の刻みの整数に丸めた値と、
//! 整数の刻みだけで決める。
//!
//! `PaCO2d`(駆動が見る PaCO2)と SpO2 は、ガス交換(`gas`)が準備の時間の後に写す。準備の時間の間は、症例の開始の値のまま。
//! 含気(区画の含気の、取り分で重み付けした平均)は、準備の時間の間は開始の値、その後はガス交換が写す。
//! `kl` は、つぶれた肺・水がたまった肺からの刺激による、**回数だけ**の上乗せ(浅く速い呼吸。症例の `drive.collapse_pct`。既定 0)。
//! 強さ `Pk` には掛けない(掛けると、換気が増えて PaCO2 が下がり、CO2 の駆動が下がって打ち消し合い、回数がほとんど変わらない)。
//! CPAP・PEEP で肺が開くと含気が増え、呼吸回数が下がる(心原性肺水腫の CPAP。オーナー決定 2026-12-13)。【推定】

use crate::units::{div_round, round_i64};

/// CO2 への感度 `kc`(/mmHg)。設定点より 4 mmHg 低いと努力が止まる
pub const KC_PER_MMHG: f64 = 0.25;
/// 低酸素への感度 `kh`(SpO2 が 90 % から 10 % 下がるごと)
pub const KH: f64 = 0.3;
/// 駆動の上限 `Dmax`
pub const D_MAX: f64 = 3.0;
/// これ以下の間は努力を出さない(`D` の 0.0001 の刻みで。0.05)
pub const D_SILENT_E4: i64 = 500;
/// `D` を整数にする倍率(0.0001 の刻み)
const E4: i64 = 10_000;
/// 1 分(ms)
const MINUTE_MS: i64 = 60_000;

/// 症例が決める、駆動の係数
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DriveParams {
    /// 鎮静の深さ `σ`(1 = 覚醒、0 = 努力なし・筋弛緩)
    pub sigma: f64,
    /// 痛み・不安などの上乗せ `D0`
    pub d0: f64,
    /// CO2 の設定点 `Pset`(mmHg)
    pub pset_mmhg: f64,
    /// つぶれた肺による上乗せ `kl`(全部つぶれたときの `D` の上乗せ)
    pub k_collapse: f64,
}

/// 駆動 `D`。`paco2d_mmhg` は駆動が見る PaCO2、`spo2_ratio` は SpO2(0〜1)
pub fn drive(params: &DriveParams, paco2d_mmhg: f64, spo2_ratio: f64) -> f64 {
    let hypoxia = (90.0 - spo2_ratio * 100.0).max(0.0) / 10.0;
    let raw = 1.0 + KC_PER_MMHG * (paco2d_mmhg - params.pset_mmhg) + KH * hypoxia + params.d0;
    params.sigma * raw.clamp(0.0, D_MAX)
}

/// 駆動が `d` になる、駆動が見る PaCO2(mmHg)。`spo2_ratio` は SpO2(0〜1)。`d` が 0 より大きく上限(σ × Dmax)より
/// 小さいときだけある(終えたときの先読みで、駆動を変えて区間を流すとき)
pub fn paco2d_for_drive(params: &DriveParams, d: f64, spo2_ratio: f64) -> Option<f64> {
    if params.sigma <= 0.0 || d <= 0.0 || d >= params.sigma * D_MAX {
        return None;
    }
    let hypoxia = (90.0 - spo2_ratio * 100.0).max(0.0) / 10.0;
    let raw = d / params.sigma;
    Some(params.pset_mmhg + (raw - 1.0 - KH * hypoxia - params.d0) / KC_PER_MMHG)
}

/// 回数に使う駆動 =min(D + σ · kl · (1 − 含気), Dmax)。`aerated` は含気(0〜1)。`D` が 0 なら上乗せしない(努力が止まっている)
pub fn rate_drive(params: &DriveParams, d: f64, aerated: f64) -> f64 {
    if d <= 0.0 {
        return d;
    }
    let collapse = params.sigma * params.k_collapse * (1.0 - aerated.clamp(0.0, 1.0));
    (d + collapse).min(D_MAX)
}

/// `D` を 0.0001 の刻みの整数に丸める(判定に使う)
pub fn drive_e4(d: f64) -> i64 {
    round_i64(d * E4 as f64)
}

/// 努力の周期(ms)= 60 秒 ÷ (f0 × (0.5 + 0.5 · D))に、呼吸ごとのゆらぎ(千分率。+50 = 5 % 長い)を掛ける。整数で計算する
pub fn period_ms(f0_bpm: u32, d_e4: i64, jitter_permil: i32) -> u64 {
    let f0 = i64::from(f0_bpm.max(1));
    // 60000 ÷ (f0 × (1 + D) ÷ 2) × (1000 + ゆらぎ) ÷ 1000
    let numerator = 2 * MINUTE_MS * E4 * (1000 + i64::from(jitter_permil));
    let denominator = f0 * (E4 + d_e4.max(0)) * 1000;
    u64::try_from(div_round(numerator, denominator))
        .unwrap_or(1)
        .max(1)
}

/// 最短の周期(ms)= 60 秒 ÷ (f0 × 2)。`D` が上限(3)のときの周期と同じ
pub fn min_period_ms(f0_bpm: u32) -> u64 {
    u64::try_from(div_round(MINUTE_MS, 2 * i64::from(f0_bpm.max(1)))).unwrap_or(1)
}

/// その呼吸の強さ `Pk`(cmH2O)= min(Pmus1 × D × ゆらぎ, Pcap)。ゆらぎを掛けても、筋力の上限は越えない
pub fn strength_cmh2o(pmus1_cmh2o: f64, pcap_cmh2o: f64, d: f64, jitter_permil: i32) -> f64 {
    let jitter = 1.0 + f64::from(jitter_permil) / 1000.0;
    (pmus1_cmh2o * d * jitter).min(pcap_cmh2o)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn awake() -> DriveParams {
        DriveParams {
            sigma: 1.0,
            d0: 0.0,
            pset_mmhg: 40.0,
            k_collapse: 0.0,
        }
    }

    /// 設定点・SpO2 が 90 % 以上なら 1。設定点より 4 mmHg 低いと 0(無呼吸の閾値)
    #[test]
    fn drive_follows_co2() {
        let p = awake();
        assert_eq!(drive(&p, 40.0, 0.97), 1.0);
        assert_eq!(drive(&p, 36.0, 0.97), 0.0);
        assert_eq!(drive(&p, 30.0, 0.97), 0.0);
        assert!((drive(&p, 44.0, 0.97) - 2.0).abs() < 1e-12);
        // 上限は 3
        assert_eq!(drive(&p, 60.0, 0.97), 3.0);
    }

    /// 低酸素: SpO2 が 90 % を 10 % 下回るごとに 0.3。鎮静は全体に掛かり、上乗せは足される
    #[test]
    fn hypoxia_sedation_and_offset() {
        let p = awake();
        assert!((drive(&p, 40.0, 0.80) - 1.3).abs() < 1e-12);
        assert_eq!(drive(&p, 40.0, 0.90), 1.0);
        let sedated = DriveParams { sigma: 0.4, ..p };
        assert!((drive(&sedated, 44.0, 0.97) - 0.8).abs() < 1e-12);
        let paralysed = DriveParams { sigma: 0.0, ..p };
        assert_eq!(drive(&paralysed, 80.0, 0.5), 0.0);
        let anxious = DriveParams { d0: 0.5, ..p };
        assert!((drive(&anxious, 40.0, 0.97) - 1.5).abs() < 1e-12);
        // 慢性の高 CO2: 設定点を上げると、同じ PaCO2 でも駆動は上がらない
        let chronic = DriveParams {
            pset_mmhg: 55.0,
            ..p
        };
        assert_eq!(drive(&chronic, 55.0, 0.97), 1.0);
    }

    /// つぶれた肺の回数の上乗せ: σ × kl × (1 − 含気)。kl 0(既定)なら含気によらない。上限 3 は越えない・D 0 なら上乗せしない
    #[test]
    fn collapse_adds_rate_drive() {
        let p = awake();
        assert_eq!(rate_drive(&p, 1.0, 0.5), 1.0);
        let edema = DriveParams {
            k_collapse: 2.0,
            ..p
        };
        assert_eq!(rate_drive(&edema, 1.0, 1.0), 1.0);
        assert!((rate_drive(&edema, 1.0, 0.6) - 1.8).abs() < 1e-12);
        assert!((rate_drive(&edema, 1.0, 0.8) - 1.4).abs() < 1e-12);
        assert_eq!(rate_drive(&edema, 2.0, 0.0), 3.0);
        assert_eq!(rate_drive(&edema, 0.0, 0.0), 0.0);
        // 範囲の外の含気は 0〜1 に収める
        assert_eq!(rate_drive(&edema, 1.0, 1.5), 1.0);
        // 鎮静で上乗せも小さくなる
        let sedated = DriveParams {
            sigma: 0.5,
            ..edema
        };
        assert!((rate_drive(&sedated, 0.5, 0.6) - 0.9).abs() < 1e-12);
    }

    /// 回数 = f0 × (0.5 + 0.5 · D)。f0 16 で、D 1 なら 16 /分(3750 ms)、D 3 なら 32 /分(最短の周期)
    #[test]
    fn period_from_drive() {
        assert_eq!(period_ms(16, 10_000, 0), 3750);
        assert_eq!(period_ms(16, 30_000, 0), 1875);
        assert_eq!(min_period_ms(16), 1875);
        // D 0.06(努力を出す下限の少し上): 16 × 0.53 = 8.48 /分
        assert_eq!(period_ms(16, 600, 0), 7075);
        // ゆらぎ ± 5 %
        assert_eq!(period_ms(16, 10_000, 50), 3938);
        assert_eq!(period_ms(16, 10_000, -50), 3563);
        assert_eq!(drive_e4(0.05), D_SILENT_E4);
        assert_eq!(drive_e4(1.23456), 12_346);
    }

    /// 強さ = min(Pmus1 × D, Pcap)。ゆらぎを掛けても、筋力の上限は越えない
    #[test]
    fn strength_is_capped() {
        assert_eq!(strength_cmh2o(8.0, 25.0, 1.0, 0), 8.0);
        assert!((strength_cmh2o(8.0, 25.0, 1.5, 50) - 12.6).abs() < 1e-12);
        assert_eq!(strength_cmh2o(8.0, 25.0, 3.0, 0), 24.0);
        assert_eq!(strength_cmh2o(10.0, 25.0, 3.0, 0), 25.0);
        assert_eq!(strength_cmh2o(10.0, 12.0, 3.0, 50), 12.0);
        assert_eq!(strength_cmh2o(10.0, 25.0, 0.0, 0), 0.0);
    }
}
