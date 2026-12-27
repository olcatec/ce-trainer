//! 造影剤の注入と、カスプ(バルサルバ洞)への逆流。
//!
//! 考え方(docs/research/cath-catheters.md「逆流」。**量・時相・残る時間は実測が見つからず、調査からの推定**。
//! どの値も呼び出す側が変えられる):
//! - 冠動脈に入るのは、その瞬間の冠動脈の流れまで。注入がそれを上回る分が、入口部から洞へあふれる(逆流)
//! - 冠動脈の流れは拡張期に多く収縮期に少ないので、逆流は主に収縮期に出る
//! - あふれた造影剤は、同じ洞の入口部より下(壁と弁尖の間)に溜まり、収縮期の駆出で洗い流される
//! - 注入が流れより少ない間は、冠動脈に入る血液は造影剤で薄まる(入口の濃さが 1 より小さい)

use libm::{exp, log};
use serde::Deserialize;

use crate::motion::Cycle;

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RefluxSpec {
    /// 注入の始まりと長さ(ms)
    pub start_ms: f64,
    pub duration_ms: f64,
    /// 注入の速さ(µL/秒)。手押しの実測の目安は左 2,100・右 1,700
    pub rate_ul_s: f64,
    /// 冠動脈の流れ(µL/秒): 収縮期と拡張期
    pub flow_systole_ul_s: f64,
    pub flow_diastole_ul_s: f64,
    /// 洞の、造影剤が溜まる所の容量(µL)
    pub pool_volume_ul: f64,
    /// 1 回の収縮の後に、洞に残る割合(0〜1)
    pub residual_per_beat: f64,
    /// 収縮期に、あふれた造影剤が上行大動脈へ流れていく強さ(0〜1)
    pub plume: f64,
}

/// ある時刻の状態(どれも 0〜1 の濃さ。reflux_ul_s だけ流量)
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RefluxState {
    /// カテーテルの内腔の濃さ(注入を始めると満ち、その後も残る)
    pub catheter: f64,
    /// 冠動脈に入る血液の濃さ
    pub inlet: f64,
    /// 洞に溜まった造影剤の濃さ
    pub pool: f64,
    /// 上行大動脈へ流れていく造影剤の濃さ
    pub plume: f64,
    /// その瞬間に洞へあふれている量(µL/秒)
    pub reflux_ul_s: f64,
    /// いまの拍の駆出の進んだ割合(0〜1。駆出の前は 0、終わった後は 1)
    pub ejection: f64,
    /// 駆出が終わってからの時間(ms)
    pub since_ejection_ms: f64,
    /// 動画の始まりからの、駆出の間の時間の合計(ms。増え続ける)。上行大動脈へ運ばれる流れの目安
    pub transport_ms: f64,
    /// 直近の駆出が始まったときの、洞に溜まっていた濃さ(いまとの差が、その駆出で吸い出された分)
    pub pool_before_ejection: f64,
}

/// 手押しの強弱の近似。注入時間に対する割合と、設定流量に対する倍率。
/// 公開動画との比較で試した波形 B を基に、濃くなる途中と離す途中を長くとる(描画用の推定値)。
const PRESSURE: [(f64, f64); 8] = [
    (0.0, 0.0),
    (0.12, 0.35),
    (0.29, 0.51),
    (0.46, 1.20),
    (0.64, 1.16),
    (0.71, 0.38),
    (0.88, 0.28),
    (1.0, 0.0),
];
/// 拡張期の洗い流しは、収縮期のこの割合
const DIASTOLIC_WASHOUT: f64 = 0.1;
const STEP_MS: f64 = 2.0;

fn ramp(x: f64) -> f64 {
    x.clamp(0.0, 1.0)
}

impl RefluxSpec {
    /// 時刻 `t_ms` の注入の速さ(µL/秒)
    pub fn injection_rate(&self, t_ms: f64) -> f64 {
        let elapsed_ms = t_ms - self.start_ms;
        if elapsed_ms <= 0.0 || elapsed_ms >= self.duration_ms {
            return 0.0;
        }
        let phase = elapsed_ms / self.duration_ms;
        for pair in PRESSURE.windows(2) {
            let ((a, low), (b, high)) = (pair[0], pair[1]);
            if phase <= b {
                let w = (phase - a) / (b - a);
                return self.rate_ul_s * (low + (high - low) * w * w * (3.0 - 2.0 * w));
            }
        }
        0.0
    }

    /// 時刻 `t_ms` の冠動脈の流れ(µL/秒)
    pub fn coronary_flow(&self, cycle: &Cycle, t_ms: f64) -> f64 {
        let systole = cycle.systole_weight(t_ms);
        self.flow_diastole_ul_s + (self.flow_systole_ul_s - self.flow_diastole_ul_s) * systole
    }

    /// 時刻 `t_ms` に冠動脈へ入る血液の濃さ(0〜1)。注入が流れより少ない間は薄まる
    pub fn inlet(&self, cycle: &Cycle, t_ms: f64) -> f64 {
        (self.injection_rate(t_ms) / self.coronary_flow(cycle, t_ms).max(1.0)).min(1.0)
    }

    /// 動脈の投影用の入口濃度(0〜1)。注入の最初の 14 % で濃くし、最後の 12 % で薄くする。
    /// 表示にだけ濃さの下限を設け、注入量・逆流・心筋と静脈の染まりは変えない。
    pub fn arterial_inlet(&self, cycle: &Cycle, t_ms: f64) -> f64 {
        let elapsed = t_ms - self.start_ms;
        if elapsed <= 0.0 || elapsed >= self.duration_ms {
            return 0.0;
        }
        let phase = elapsed / self.duration_ms;
        let x = ramp((phase / 0.14).min((1.0 - phase) / 0.12));
        let envelope = x * x * (3.0 - 2.0 * x);
        let flow = self.coronary_flow(cycle, t_ms).max(1.0);
        // 既定の左冠動脈でも、拡張期に 0.975 を保つ。弱い注入では流量に応じて下げる。
        let peak = ramp(1.30 * self.rate_ul_s / flow);
        (self.injection_rate(t_ms) / flow)
            .max(peak * envelope)
            .min(1.0)
    }

    /// 造影剤の移動時間(ms)を求める。2 ms ごとの流れを 1 拍の平均で正規化して積分する。
    fn flow_times(&self, cycle: &Cycle, step_ms: f64, count: usize) -> impl Iterator<Item = f64> {
        const STEP: f64 = 2.0;
        let mut mean = 0.0;
        let mut s = 0.0;
        while s < cycle.length_ms {
            mean += self.coronary_flow(cycle, s);
            s += STEP;
        }
        let mean = (mean / (cycle.length_ms / STEP)).max(1.0);
        let mut total = 0.0;
        let mut s = 0.0;
        (0..count).map(move |i| {
            let t = step_ms * i as f64;
            // 完了した区間だけ積算する。出力時刻が刻みの途中なら端数を次に持ち越さない。
            while s + STEP <= t {
                total += self.coronary_flow(cycle, s) / mean * STEP;
                s += STEP;
            }
            if t > s {
                total + self.coronary_flow(cycle, s) / mean * (t - s)
            } else {
                total
            }
        })
    }

    /// 時刻 0 から `t_ms` までの冠動脈の流れで進む時間(ms)。
    pub fn flow_time(&self, cycle: &Cycle, t_ms: f64) -> f64 {
        self.flow_times(cycle, t_ms, 2).last().unwrap_or_default()
    }

    /// 最初の時刻を 0 とする移動時間の表(ms)。角度を比較するときも積分は一度で済ませる。
    pub fn flow_time_curve(&self, cycle: &Cycle, step_ms: f64, count: usize) -> Vec<f32> {
        self.flow_times(cycle, step_ms, count)
            .map(|t| t as f32)
            .collect()
    }

    /// 動画の始まりから時刻 `t_ms` までを少しずつ進めて、その時刻の状態を出す
    pub fn at(&self, cycle: &Cycle, t_ms: f64) -> RefluxState {
        let volume = self.pool_volume_ul.max(1.0);
        let residual = self.residual_per_beat.clamp(0.01, 0.99);
        // 駆出の間に、溜まった量が residual 倍になる速さ
        let washout = -log(residual) / cycle.ejection_ms;
        let mut pooled = 0.0;
        let mut transport = 0.0;
        let mut before_ejection = 0.0;
        let mut was_ejecting = false;
        let mut t = 0.0;
        loop {
            let injection = self.injection_rate(t);
            let flow = self.coronary_flow(cycle, t).max(1.0);
            let reflux = (injection - flow).max(0.0);
            let ejecting = cycle.ejection_weight(t);
            let systole = cycle.systole_weight(t);
            if ejecting > 0.0 && !was_ejecting {
                before_ejection = (pooled / volume).min(1.0);
            }
            was_ejecting = ejecting > 0.0;
            // 収縮期は、あふれた分の一部がそのまま上行大動脈へ流れる
            let into_pool = reflux * (1.0 - self.plume.clamp(0.0, 1.0) * 0.6 * ejecting);
            let rate = washout * (DIASTOLIC_WASHOUT + (1.0 - DIASTOLIC_WASHOUT) * ejecting);
            if t >= t_ms {
                let pool = (pooled / volume).min(1.0);
                let (ejection, since_ejection_ms) = cycle.ejection_progress(t);
                return RefluxState {
                    catheter: ramp((t - self.start_ms + 60.0) / 120.0),
                    inlet: self.inlet(cycle, t),
                    pool,
                    plume: (self.plume.clamp(0.0, 1.0) * (reflux / 1000.0) * systole
                        + 0.3 * pool * ejecting)
                        .min(1.0),
                    reflux_ul_s: reflux,
                    ejection,
                    since_ejection_ms,
                    transport_ms: transport,
                    pool_before_ejection: before_ejection,
                };
            }
            pooled = (pooled + into_pool * STEP_MS / 1000.0) * exp(-rate * STEP_MS);
            // 溜まる所からあふれた分は、上行大動脈へ流れる
            pooled = pooled.min(volume * 1.2);
            transport += ejecting * STEP_MS;
            t += STEP_MS;
        }
    }
}
