//! NPPV のリークの見積もり(docs/models/ventilator.md「NPPV のリークの見積もり」)。
//!
//! 機械は、マスクの種類の設定から意図的リーク(呼気ポート)の曲線を知っている。毎呼吸、呼気の終わりの 100 ms の平均の
//! 送気の流量と圧から、意図しないリークの係数 `ku` を見積もり直す。
//!
//! ```text
//! ku = max( 0, (送気の流量 − 意図的リーク(Py)) / √Py )
//! 患者の流量 = 送気の流量 − 意図的リーク(Py) − ku · √Py
//! ```
//!
//! - 呼気の送気の流量と圧は 10 ms の桶(整数の和)で数え、直近 100 ms(10 桶)を持つ。
//! - 呼気の終わりの 100 ms が落ち着いていない(前半 50 ms と後半 50 ms の送気の流量の平均が 2 L/min を越えて違う。
//!   まだ吐いている・吸い始めている)か、呼気が 100 ms に満たないときは、代わりに「1 呼吸の量の釣り合い」で見積もる【独自】:
//!   1 呼吸(前の見積もりから今まで)の患者の出入りは 0 とみなし、`ku = Σ(送気 − 意図的リーク) / Σ√Py`。
//!   リークが急に増えてオートトリガーが続くと、呼気の終わりが来ないまま短い呼吸が続き、呼気の終わりの見積もりだけでは
//!   追いつけない(実装で確認)ため。
//! - 呼気が 3 秒を越えて続いたら、その後は 1 秒ごとに見積もり直す(リークが急に減ったときに、患者の流量が負に寄ったまま
//!   トリガーできなくなるのを防ぐ)。
//! - 意図的リークと `√Py` は、整数の測定値から浮動小数で計算し、すぐ整数に丸める(判定は整数だけ)。
//!   `ku` は µL/s/√cmH2O の整数で持つ(状態のハッシュの単位)。

use crate::circuit::leak::Leak;
use crate::hash::Fnv;
use crate::units::{div_round, round_i64};

use super::settings::MaskType;

/// トリガー: 見積もった患者の流量がこれ以上(mL/min)【独自】
pub const NPPV_TRIGGER_MLPM: i32 = 3000;
/// 送気が逆流できる流量(mL/min。負の向き)【独自】
pub const BLOWER_MIN_MLPM: i32 = -60_000;
/// 呼気がこれ(ms)を越えて続いたら、その後は 1 秒ごとに見積もり直す
pub const LONG_EXP_MS: u64 = 3000;
/// 長い呼気の見積もり直しの間隔(ms)
pub const REESTIMATE_MS: u64 = 1000;
/// 桶の長さ(ms)
const BUCKET_MS: u32 = 10;
/// 持つ桶の数(100 ms)
const BUCKETS: usize = 10;
/// 呼気の終わりが落ち着いているとみなす、前半と後半の送気の流量の平均の差(mL/min)【独自】
const STABLE_MLPM: i64 = 2000;
/// 見積もりに使う、いちばん低い圧(0.01 cmH2O)。これより低いと `√Py` で割れない
const MIN_PY_CCM: i64 = 100;

/// 機械が知っている呼気ポートの曲線(マスクの種類の設定から)
fn port_leak(mask: MaskType) -> Leak {
    let (k_centi, n_centi) = mask.port_curve();
    Leak::new(k_centi, n_centi)
}

/// 意図的リーク(mL/min)。圧は 0.01 cmH2O
fn port_mlpm(mask: MaskType, py_ccm: i64) -> i64 {
    round_i64(port_leak(mask).flow_lps(py_ccm as f64 / 100.0) * 60_000.0)
}

/// `√Py` の 1000 倍(圧は 0.01 cmH2O。負の圧は 0)
fn sqrt_milli(py_ccm: i64) -> i64 {
    round_i64(libm::sqrt(py_ccm.max(0) as f64 / 100.0) * 1000.0)
}

/// 「送気 − 意図的リーク」(mL/min)と √Py の 1000 倍から、`ku`(µL/s/√cmH2O)。負は 0
fn ku_of(excess_mlpm_sum: i64, sqrt_milli_sum: i64) -> u32 {
    if sqrt_milli_sum <= 0 {
        return 0;
    }
    // mL/min → µL/s は × 1000 ÷ 60。√Py の 1000 倍で割るので、さらに × 1000
    let ku = div_round(excess_mlpm_sum.max(0) * 1_000_000, 60 * sqrt_milli_sum);
    u32::try_from(ku).unwrap_or(u32::MAX)
}

/// どちらの方法で見積もったか(テストと報告用)
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EstimateMethod {
    /// 呼気の終わりの 100 ms
    EndExpiration,
    /// 1 呼吸の量の釣り合い
    BreathBalance,
}

/// リークの見積もり(整数の状態だけ)
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct LeakEstimator {
    /// 意図しないリークの係数 `ku`(µL/s/√cmH2O)。始めは 0(準備の時間の間に見積もる)
    ku_ulps: u32,
    /// 桶ごとの送気の流量の和(mL/min × ms)と圧の和(0.01 cmH2O × ms)。`head` が次に書く桶(満ちていれば、いちばん古い桶)
    blower_sums: [i64; BUCKETS],
    py_sums: [i64; BUCKETS],
    head: usize,
    /// この呼気で満ちた桶の数(上限 `BUCKETS`)
    filled: usize,
    /// いま数えている桶
    current_blower: i64,
    current_py: i64,
    current_ticks: u32,
    /// 前の見積もりからの「送気 − 意図的リーク」の和(mL/min × ms)と √Py の 1000 倍の和
    balance_excess: i64,
    balance_sqrt: i64,
    /// 最後の刻みの、見積もった患者の流量と意図的リーク(mL/min)
    patient_mlpm: i32,
    port_mlpm: i32,
    /// 計算の使い回し: 前の刻みの(マスクの種類, 圧)と、その意図的リーク・√Py の 1000 倍。入力だけから決まる値なので、
    /// 状態のハッシュには入れない(圧が変わらない刻みで、べき乗と平方根を計算し直さない)
    cache: Option<(MaskType, i64, i64, i64)>,
}

impl LeakEstimator {
    /// 意図しないリークの係数(µL/s/√cmH2O)
    pub fn ku_ulps(&self) -> u32 {
        self.ku_ulps
    }

    /// 最後の刻みの、見積もった患者の流量(mL/min。吸気で正)
    pub fn patient_mlpm(&self) -> i32 {
        self.patient_mlpm
    }

    /// この刻みの患者の流量と意図的リーク(mL/min)を見積もる。`blower_mlpm` は送気の流量の測定値
    pub fn patient_flow(&mut self, mask: MaskType, blower_mlpm: i32, py_ccm: i32) -> (i32, i32) {
        let py = i64::from(py_ccm);
        let (port, root) = match self.cache {
            Some((cached_mask, cached_py, port, root))
                if cached_mask == mask && cached_py == py =>
            {
                (port, root)
            }
            _ => {
                let computed = (port_mlpm(mask, py), sqrt_milli(py));
                self.cache = Some((mask, py, computed.0, computed.1));
                computed
            }
        };
        // ku(µL/s/√cmH2O)× √Py の 1000 倍 ÷ 1000 = µL/s。mL/min = µL/s × 60 ÷ 1000
        let unintended = div_round(i64::from(self.ku_ulps) * root * 60, 1_000_000);
        let excess = i64::from(blower_mlpm) - port;
        self.balance_excess += excess;
        self.balance_sqrt += root;
        self.patient_mlpm = to_i32(excess - unintended);
        self.port_mlpm = to_i32(port);
        (self.patient_mlpm, self.port_mlpm)
    }

    /// 呼気が始まった: 桶を空にする
    pub fn expiration_started(&mut self) {
        self.blower_sums = [0; BUCKETS];
        self.py_sums = [0; BUCKETS];
        self.head = 0;
        self.filled = 0;
        self.current_blower = 0;
        self.current_py = 0;
        self.current_ticks = 0;
    }

    /// 呼気相の刻みの測定値を桶に足す
    pub fn observe_expiration(&mut self, blower_mlpm: i32, py_ccm: i32) {
        self.current_blower += i64::from(blower_mlpm);
        self.current_py += i64::from(py_ccm);
        self.current_ticks += 1;
        if self.current_ticks == BUCKET_MS {
            self.blower_sums[self.head] = self.current_blower;
            self.py_sums[self.head] = self.current_py;
            self.head = (self.head + 1) % BUCKETS;
            self.filled = (self.filled + 1).min(BUCKETS);
            self.current_blower = 0;
            self.current_py = 0;
            self.current_ticks = 0;
        }
    }

    /// 呼気の終わりの 100 ms の送気の流量と圧の平均(mL/min・0.01 cmH2O)。落ち着いていなければ無い
    fn end_expiration(&self) -> Option<(i64, i64)> {
        if self.filled < BUCKETS {
            return None;
        }
        let half = BUCKETS / 2;
        let (mut early, mut late, mut py) = (0_i64, 0_i64, 0_i64);
        for offset in 0..BUCKETS {
            let index = (self.head + offset) % BUCKETS;
            if offset < half {
                early += self.blower_sums[index];
            } else {
                late += self.blower_sums[index];
            }
            py += self.py_sums[index];
        }
        let half_ms = (half as i64) * i64::from(BUCKET_MS);
        if (div_round(late, half_ms) - div_round(early, half_ms)).abs() > STABLE_MLPM {
            return None;
        }
        let ms = 2 * half_ms;
        Some((div_round(early + late, ms), div_round(py, ms)))
    }

    /// `ku` を見積もり直す。呼気の終わりの 100 ms が使えなければ、1 呼吸の量の釣り合いで。どちらも使えなければ変えない
    pub fn estimate(&mut self, mask: MaskType) -> Option<EstimateMethod> {
        let method = match self.end_expiration() {
            Some((blower_mlpm, py_ccm)) if py_ccm >= MIN_PY_CCM => {
                self.ku_ulps = ku_of(blower_mlpm - port_mlpm(mask, py_ccm), sqrt_milli(py_ccm));
                Some(EstimateMethod::EndExpiration)
            }
            _ if self.balance_sqrt > 0 => {
                self.ku_ulps = ku_of(self.balance_excess, self.balance_sqrt);
                Some(EstimateMethod::BreathBalance)
            }
            _ => None,
        };
        self.balance_excess = 0;
        self.balance_sqrt = 0;
        method
    }

    pub fn hash_into(&self, h: &mut Fnv) {
        h.write_u64(self.ku_ulps.into());
        h.write_u64(self.head as u64);
        h.write_u64(self.filled as u64);
        for index in 0..self.filled {
            h.write_u64(self.blower_sums[index] as u64);
            h.write_u64(self.py_sums[index] as u64);
        }
        h.write_u64(self.current_blower as u64);
        h.write_u64(self.current_py as u64);
        h.write_u64(self.current_ticks.into());
        h.write_u64(self.balance_excess as u64);
        h.write_u64(self.balance_sqrt as u64);
        h.write_u64(i64::from(self.patient_mlpm) as u64);
        h.write_u64(i64::from(self.port_mlpm) as u64);
    }
}

fn to_i32(value: i64) -> i32 {
    i32::try_from(value).unwrap_or(if value < 0 { i32::MIN } else { i32::MAX })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 口鼻マスクの呼気ポートは、10 cmH2O で約 27 L/min
    #[test]
    fn intentional_leak_curve() {
        let at10 = port_mlpm(MaskType::Oronasal, 1000);
        assert!((26_500..=27_500).contains(&at10), "{at10}");
        assert_eq!(port_mlpm(MaskType::Oronasal, 0), 0);
        assert!(port_mlpm(MaskType::Nasal, 1000) < at10);
        assert!(port_mlpm(MaskType::FullFace, 1000) > at10);
    }

    /// 意図しないリーク `k √P`(k 20 L/min)を足した送気から、`ku` が出る。患者の流量は 0 に戻る
    #[test]
    fn end_expiration_recovers_unintended_leak() {
        let mut estimator = LeakEstimator::default();
        let py_ccm = 500;
        let leak_mlpm = round_i64(20_000.0 * libm::sqrt(5.0));
        let blower = to_i32(port_mlpm(MaskType::Oronasal, 500) + leak_mlpm);
        estimator.expiration_started();
        for _ in 0..100 {
            estimator.patient_flow(MaskType::Oronasal, blower, py_ccm);
            estimator.observe_expiration(blower, py_ccm);
        }
        assert_eq!(
            estimator.estimate(MaskType::Oronasal),
            Some(EstimateMethod::EndExpiration)
        );
        // 20 L/min = 333,333 µL/s
        assert!(
            estimator.ku_ulps().abs_diff(333_333) < 200,
            "{}",
            estimator.ku_ulps()
        );
        let (patient, _) = estimator.patient_flow(MaskType::Oronasal, blower, py_ccm);
        assert!(patient.abs() <= 10, "{patient}");
    }

    /// 呼気の終わりが落ち着いていなければ、1 呼吸の量の釣り合いで見積もる(患者の吸って吐いた分は打ち消し合う)
    #[test]
    fn breath_balance_when_expiration_is_not_settled() {
        let mut estimator = LeakEstimator::default();
        let py_ccm = 900;
        let leak_mlpm = round_i64(10_000.0 * 3.0);
        let base = port_mlpm(MaskType::Oronasal, 900) + leak_mlpm;
        // 1 秒吸って(+20 L/min)、0.5 秒で吐く(−80 L/min から 0 へ直線に。量は同じ)。呼気の終わりはまだ動いている
        for tick in 0..1500_i64 {
            let patient = if tick < 1000 {
                20_000
            } else {
                -80_000 * (1500 - tick) / 500
            };
            let blower = to_i32(base + patient);
            estimator.patient_flow(MaskType::Oronasal, blower, py_ccm);
            if tick == 1000 {
                estimator.expiration_started();
            }
            if tick >= 1000 {
                estimator.observe_expiration(blower, py_ccm);
            }
        }
        assert_eq!(
            estimator.estimate(MaskType::Oronasal),
            Some(EstimateMethod::BreathBalance)
        );
        // 10 L/min = 166,667 µL/s
        assert!(
            estimator.ku_ulps().abs_diff(166_667) < 500,
            "{}",
            estimator.ku_ulps()
        );
    }
}
