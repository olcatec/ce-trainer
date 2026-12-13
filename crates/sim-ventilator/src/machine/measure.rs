//! 測定値(docs/models/ventilator.md「測定値」)。整数の測定値(`Sensed`)だけから、整数で積み上げる。
//!
//! 「直近 N 刻みの値の列」は持たない(状態が大きくなり、ハッシュに入れにくい)。
//! PEEP(呼気の終わりの 50 ms の平均)は、呼気の始まりから 50 ms ごとの桶で数える。
//! 分時換気量と呼吸回数は、終わった呼吸の記録(整数)の列から出す。
//! 呼気の時定数(呼気量の 63 % を吐くまでの時間)は、呼気の量を 20 ms ごとに覚えておき、呼吸の終わりに出す。

use serde::Serialize;

use crate::hash::Fnv;
use crate::plant::Sensed;
use crate::units::div_round;

/// PEEP の桶の長さ(ms)
const PEEP_BUCKET_MS: u32 = 50;
/// 分時換気量と呼吸回数は、この時間(ms)の中に終わった呼吸から出す
const TREND_WINDOW_MS: u64 = 30_000;
/// 足りなければ、直近のこの数の呼吸から出す
const TREND_MIN_BREATHS: usize = 4;
/// 流量(mL/min)を 1 ms ずつ足した合計を mL に直す割る数
const MLPM_MS_PER_ML: i64 = 60_000;
/// 呼気の時定数: 呼気の量を覚える間隔(ms)
const TAU_STEP_MS: u32 = 20;
/// 呼気の時定数: 覚える点の数の上限(10 秒ぶん。その後に 63 % に届く呼気は、時定数を出さない)
const TAU_POINTS: usize = 500;
/// 呼気の時定数: 呼気量に対する %
const TAU_PCT: i64 = 63;
/// プラトー圧を出す、吸気ポーズの長さの下限(ms)
pub const PLATEAU_PAUSE_MS: u32 = 300;

/// 1 呼吸の測定値(吸気の始まりから、次の吸気の始まりまで)
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct BreathMeasure {
    /// ピーク圧: 1 呼吸の中の Y ピースの圧の最高(0.01 cmH2O)
    pub peak_ccm: i32,
    /// 平均気道内圧: 1 呼吸周期の平均(0.01 cmH2O)
    pub mean_ccm: i32,
    /// PEEP: 呼気の終わりの平均(0.01 cmH2O)。50 ms の桶で数えるので、終わりの 50〜99 ms の平均になる
    pub peep_ccm: i32,
    /// 吸気の 1 回換気量: Y ピースの流量を吸気相で積分(mL)。0 未満は 0
    pub vti_ml: i32,
    /// 呼気の 1 回換気量: Y ピースの流量を呼気相で積分(mL。吐いた量が正)。0 未満は 0
    /// (回路が外れている間は、戻ってくる気体が無い)
    pub vte_ml: i32,
    /// 吸気相の長さ(ms)
    pub insp_ms: u32,
    /// 呼気相の長さ(ms)
    pub exp_ms: u32,
    /// I:E の E 側(I を 1 としたときの E × 100。1:2 = 200)
    pub ie_ratio_x100: u32,
    /// 動的コンプライアンス: 呼気の 1 回換気量 ÷ (ピーク圧 − PEEP)(µL/cmH2O)。分母が 0 以下なら無い
    pub cdyn_ulpc: Option<u32>,
    /// プラトー圧(0.01 cmH2O): 吸気ホールドの終わりの圧。吸気ポーズが 0.3 秒以上あれば、その終わりの圧。どちらも無ければ無い
    pub pplat_ccm: Option<i32>,
    /// リークの量: 1 呼吸周期の「吸気弁の流量 − 呼気弁の流量」の積分(mL)。0 未満は 0。
    /// カフ漏れ(Y ピースより患者の側)も、回路のリーク(機械の側)も、回路外れで逃げた分も入る
    pub leak_ml: i32,
    /// リーク: リークの量 ÷ (リークの量 + 呼気の量)(%。0〜100)。回路外れは 100。分母が 0 なら無い
    pub leak_pct: Option<u32>,
    /// 呼気の時定数: 呼気の始めから、呼気量の 63 % を吐くまでの時間(ms)。吐いた量が 0 以下・10 秒までに届かなければ無い
    pub exp_tau_ms: Option<u32>,
    /// 呼気相の終わりの呼気流量 ÷ 呼気相の呼気流量のピーク(%。APRV の低圧相の終わりの指標)。
    /// Y ピースの流量で見る。呼気の流量が無ければ無い。呼気相の最後の刻みで吸っていれば 0
    pub exp_end_flow_pct: Option<u32>,
    /// NPPV の総リーク(mL/min): 1 呼吸周期の送気の流量の平均(患者の出入りは 1 周期でほぼ 0)。NPPV でなければ無い
    pub total_leak_mlpm: Option<i32>,
    /// NPPV の患者リーク(mL/min): 総リーク − 意図的リーク(機械が知っている呼気ポートの曲線から)。NPPV でなければ無い
    pub patient_leak_mlpm: Option<i32>,
}

/// 分時換気量と呼吸回数
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Trend {
    /// 分時換気量(mL/min。呼気の量から)
    pub minute_volume_mlpm: u32,
    /// 呼吸回数(/分。総数)
    pub rate_total_bpm: u32,
    /// 呼吸回数(/分。自発の数)
    pub rate_spont_bpm: u32,
    /// RSBI: 回数 ÷ 1 回換気量(L)(/分/L)。自発呼吸のモード(PSV/CPAP)のときだけ出す
    pub rsbi: Option<u32>,
}

/// 終わった呼吸の記録(分時換気量と呼吸回数に使う)
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct BreathRecord {
    /// 呼吸が終わった刻み(機械の時計)
    end_tick: u64,
    duration_ms: u32,
    /// 吸気相の長さ(ms)
    insp_ms: u32,
    /// 呼気相の流量の合計(mL/min × ms。吐いた量が正)
    exp_sum_mlpm_ms: i64,
    spontaneous: bool,
}

/// 測定の積み上げ
#[derive(Clone, Debug)]
pub struct Monitor {
    /// いまの呼吸の、圧の最高・合計・刻みの数
    peak_ccm: i32,
    py_sum_ccm: i64,
    ticks: u32,
    insp_ticks: u32,
    /// Y ピースの流量の合計(mL/min × ms)。吸気相と呼気相(呼気相は負になる)
    insp_sum_mlpm_ms: i64,
    exp_sum_mlpm_ms: i64,
    /// 「吸気弁の流量 − 呼気弁の流量」の合計(mL/min × ms)。1 呼吸周期の全体と、そのうちの吸気相
    net_sum_mlpm_ms: i64,
    insp_net_sum_mlpm_ms: i64,
    /// PEEP の桶: いま数えている桶と、その前の満ちた桶
    bucket_sum_ccm: i64,
    bucket_ticks: u32,
    full_bucket_sum_ccm: Option<i64>,
    /// この呼吸のプラトー圧(吸気ホールド・0.3 秒以上の吸気ポーズの終わりの圧)
    pplat_ccm: Option<i32>,
    /// 呼気の始めから 20 ms ごとの、吐いた量(mL/min × ms)
    exp_trace: Vec<i64>,
    /// 呼気相の呼気流量のピークと、呼気相の最後の刻みの呼気流量(mL/min。吐く向きが正)
    exp_peak_mlpm: i32,
    exp_last_mlpm: i32,
    /// NPPV: 意図的リーク(機械の見積もり)の合計(mL/min × ms)。NPPV でなければ無い
    port_sum_mlpm_ms: Option<i64>,
    records: Vec<BreathRecord>,
    last: Option<BreathMeasure>,
}

impl Default for Monitor {
    fn default() -> Self {
        Monitor {
            peak_ccm: i32::MIN,
            py_sum_ccm: 0,
            ticks: 0,
            insp_ticks: 0,
            insp_sum_mlpm_ms: 0,
            exp_sum_mlpm_ms: 0,
            net_sum_mlpm_ms: 0,
            insp_net_sum_mlpm_ms: 0,
            bucket_sum_ccm: 0,
            bucket_ticks: 0,
            full_bucket_sum_ccm: None,
            pplat_ccm: None,
            exp_trace: Vec::new(),
            exp_peak_mlpm: 0,
            exp_last_mlpm: 0,
            port_sum_mlpm_ms: None,
            records: Vec::new(),
            last: None,
        }
    }
}

impl Monitor {
    /// この刻みの測定値を足す。`inspiring` は、この刻みが吸気相だったか
    pub fn accumulate(&mut self, inspiring: bool, sensed: &Sensed) {
        self.peak_ccm = self.peak_ccm.max(sensed.py_ccm);
        self.py_sum_ccm += i64::from(sensed.py_ccm);
        self.ticks += 1;
        let net_mlpm = i64::from(sensed.q_in_mlpm) - i64::from(sensed.q_ex_mlpm);
        self.net_sum_mlpm_ms += net_mlpm;
        if inspiring {
            self.insp_ticks += 1;
            self.insp_sum_mlpm_ms += i64::from(sensed.q_y_mlpm);
            self.insp_net_sum_mlpm_ms += net_mlpm;
            return;
        }
        self.exp_sum_mlpm_ms += i64::from(sensed.q_y_mlpm);
        self.exp_last_mlpm = -sensed.q_y_mlpm;
        self.exp_peak_mlpm = self.exp_peak_mlpm.max(self.exp_last_mlpm);
        self.bucket_sum_ccm += i64::from(sensed.py_ccm);
        self.bucket_ticks += 1;
        if self.bucket_ticks == PEEP_BUCKET_MS {
            self.full_bucket_sum_ccm = Some(self.bucket_sum_ccm);
            self.bucket_sum_ccm = 0;
            self.bucket_ticks = 0;
        }
        let exp_ticks = self.ticks - self.insp_ticks;
        if exp_ticks.is_multiple_of(TAU_STEP_MS) && self.exp_trace.len() < TAU_POINTS {
            self.exp_trace.push(-self.exp_sum_mlpm_ms);
        }
    }

    /// NPPV: この刻みの意図的リークの見積もり(mL/min)を足す
    pub fn accumulate_port(&mut self, port_mlpm: i32) {
        *self.port_sum_mlpm_ms.get_or_insert(0) += i64::from(port_mlpm);
    }

    /// この呼吸のプラトー圧を覚える(吸気ホールド・0.3 秒以上の吸気ポーズの終わりの圧)
    pub fn set_plateau(&mut self, pplat_ccm: i32) {
        self.pplat_ccm = Some(pplat_ccm);
    }

    /// いまの呼吸の、ここまでの圧の最高(0.01 cmH2O)
    pub fn peak_ccm(&self) -> i32 {
        self.peak_ccm
    }

    /// 呼気の時定数(ms): 覚えた点の間を直線でつないで、呼気量の 63 % に届いた時間を出す
    fn exp_tau_ms(&self, exhaled_mlpm_ms: i64) -> Option<u32> {
        if exhaled_mlpm_ms <= 0 {
            return None;
        }
        // 比べる値を 100 倍して、割り算を避ける
        let target = exhaled_mlpm_ms * TAU_PCT;
        let mut previous = 0_i64;
        for (index, &value) in self.exp_trace.iter().enumerate() {
            if value * 100 >= target {
                let step = i64::from(TAU_STEP_MS);
                let rise = (value - previous) * 100;
                let within = if rise > 0 {
                    div_round((target - previous * 100) * step, rise)
                } else {
                    step
                };
                return u32::try_from(index as i64 * step + within).ok();
            }
            previous = value;
        }
        None
    }

    /// 吸気の始まりからの、Y ピースを通った正味の量(mL。換気量の波形)
    pub fn volume_ml(&self) -> f32 {
        (self.insp_sum_mlpm_ms + self.exp_sum_mlpm_ms) as f32 / MLPM_MS_PER_ML as f32
    }

    /// いまの吸気相で Y ピースを通った量(mL/min × ms)
    pub fn insp_sum_mlpm_ms(&self) -> i64 {
        self.insp_sum_mlpm_ms
    }

    /// いまの吸気相で、吸気弁から送って呼気弁から出なかった正味の量(mL/min × ms)。
    /// Y ピースをふさいだ回路に入れた量(回路のコンプライアンスの計算)に使う
    pub fn insp_net_sum_mlpm_ms(&self) -> i64 {
        self.insp_net_sum_mlpm_ms
    }

    /// いまの呼吸に、吸気相の刻みがあったか(PSV の開始の直後は、吸気の無いまま最初のトリガーを待つ)
    pub fn has_inspiration(&self) -> bool {
        self.insp_ticks > 0
    }

    /// いまの呼気相で吐いた量(mL/min × ms。吐いた量が正)
    pub fn exhaled_mlpm_ms(&self) -> i64 {
        -self.exp_sum_mlpm_ms
    }

    /// 最後に終わった呼吸の測定値
    pub fn last(&self) -> Option<BreathMeasure> {
        self.last
    }

    /// 分時換気量と呼吸回数に使う呼吸(直近 30 秒に終わった呼吸。足りなければ直近 4 呼吸)
    fn recent(&self, now_tick: u64) -> &[BreathRecord] {
        let in_window = self
            .records
            .iter()
            .filter(|r| r.end_tick + TREND_WINDOW_MS > now_tick)
            .count();
        let used = in_window.max(TREND_MIN_BREATHS).min(self.records.len());
        &self.records[self.records.len() - used..]
    }

    /// 平均の吸気時間(ms)。同じ呼吸の集まりから出す。吸気の無い記録(開始の直後)は入れない。無ければ 0
    pub fn mean_insp_ms(&self, now_tick: u64) -> u32 {
        let (mut sum, mut count) = (0_i64, 0_i64);
        for record in self.recent(now_tick).iter().filter(|r| r.insp_ms > 0) {
            sum += i64::from(record.insp_ms);
            count += 1;
        }
        if count == 0 {
            return 0;
        }
        u32::try_from(div_round(sum, count)).unwrap_or(0)
    }

    fn peep_ccm(&self) -> i32 {
        let (sum, ticks) = match self.full_bucket_sum_ccm {
            Some(full) => (
                full + self.bucket_sum_ccm,
                PEEP_BUCKET_MS + self.bucket_ticks,
            ),
            None => (self.bucket_sum_ccm, self.bucket_ticks),
        };
        if ticks == 0 {
            // 呼気相が 1 刻みも無い(設定の制約で起きないが、0 で割らない)
            return self.peak_ccm;
        }
        to_i32(div_round(sum, i64::from(ticks)))
    }

    /// 呼吸を締めて、測定値を返す。`end_tick` は次の吸気が始まる刻み(機械の時計)
    pub fn finish_breath(&mut self, end_tick: u64, spontaneous: bool) -> BreathMeasure {
        let peep_ccm = self.peep_ccm();
        let exp_ticks = self.ticks - self.insp_ticks;
        // 表示の量は 0 で止める(回路が外れている間は、弁から逃げた流量が「患者の向き」に出る)
        let inhaled_mlpm_ms = self.insp_sum_mlpm_ms.max(0);
        let exhaled_mlpm_ms = (-self.exp_sum_mlpm_ms).max(0);
        let leaked_mlpm_ms = self.net_sum_mlpm_ms.max(0);
        let above_peep_ccm = i64::from(self.peak_ccm) - i64::from(peep_ccm);
        // mL × 1000 ÷ (0.01 cmH2O ÷ 100) = µL/cmH2O。合計は mL/min × ms なので、さらに 60,000 で割る
        let cdyn_ulpc = (above_peep_ccm > 0 && exhaled_mlpm_ms > 0)
            .then(|| div_round(exhaled_mlpm_ms * 5, 3 * above_peep_ccm))
            .and_then(|value| u32::try_from(value).ok());
        let ticks = i64::from(self.ticks.max(1));
        // NPPV の総リークは、送気の正味(逆流は引く)の平均。リークの % は出さない(L/min で出す)
        let total_leak_mlpm = self
            .port_sum_mlpm_ms
            .map(|_| to_i32(div_round(self.net_sum_mlpm_ms, ticks)));
        let patient_leak_mlpm = self
            .port_sum_mlpm_ms
            .map(|port| to_i32(div_round(self.net_sum_mlpm_ms - port, ticks)));
        let leak_pct = (self.port_sum_mlpm_ms.is_none() && leaked_mlpm_ms + exhaled_mlpm_ms > 0)
            .then(|| div_round(leaked_mlpm_ms * 100, leaked_mlpm_ms + exhaled_mlpm_ms))
            .and_then(|value| u32::try_from(value).ok());
        let measure = BreathMeasure {
            peak_ccm: self.peak_ccm,
            mean_ccm: to_i32(div_round(self.py_sum_ccm, i64::from(self.ticks.max(1)))),
            peep_ccm,
            vti_ml: to_i32(div_round(inhaled_mlpm_ms, MLPM_MS_PER_ML)),
            vte_ml: to_i32(div_round(exhaled_mlpm_ms, MLPM_MS_PER_ML)),
            insp_ms: self.insp_ticks,
            exp_ms: exp_ticks,
            ie_ratio_x100: u32::try_from(div_round(
                i64::from(exp_ticks) * 100,
                i64::from(self.insp_ticks.max(1)),
            ))
            .unwrap_or(0),
            cdyn_ulpc,
            pplat_ccm: self.pplat_ccm,
            leak_ml: to_i32(div_round(leaked_mlpm_ms, MLPM_MS_PER_ML)),
            leak_pct,
            exp_tau_ms: self.exp_tau_ms(exhaled_mlpm_ms),
            exp_end_flow_pct: (self.exp_peak_mlpm > 0)
                .then(|| {
                    div_round(
                        i64::from(self.exp_last_mlpm.max(0)) * 100,
                        i64::from(self.exp_peak_mlpm),
                    )
                })
                .and_then(|value| u32::try_from(value).ok()),
            total_leak_mlpm,
            patient_leak_mlpm,
        };
        self.records.push(BreathRecord {
            end_tick,
            duration_ms: self.ticks,
            insp_ms: self.insp_ticks,
            exp_sum_mlpm_ms: exhaled_mlpm_ms,
            spontaneous,
        });
        // 古い記録を捨てる(足りないときに使う分は残す)
        while self.records.len() > TREND_MIN_BREATHS
            && self.records[0].end_tick + TREND_WINDOW_MS <= end_tick
        {
            self.records.remove(0);
        }
        let records = std::mem::take(&mut self.records);
        // 呼気の量の列は、入れ物を使い回す(呼吸ごとに確保し直さない)
        let mut exp_trace = std::mem::take(&mut self.exp_trace);
        exp_trace.clear();
        *self = Monitor {
            exp_trace,
            records,
            last: Some(measure),
            ..Monitor::default()
        };
        measure
    }

    /// いまの積み上げを捨てる(呼吸として記録しない)。PSV の開始の直後の、吸気の無い待ちの区間に使う
    pub fn discard(&mut self) {
        let records = std::mem::take(&mut self.records);
        *self = Monitor {
            records,
            last: self.last,
            ..Monitor::default()
        };
    }

    /// 分時換気量と呼吸回数。直近 30 秒に終わった呼吸から(足りなければ直近 4 呼吸)。終わった呼吸が無ければ無い。
    /// `with_rsbi` は、RSBI も出すか(自発呼吸のモードのときだけ)
    pub fn trend(&self, now_tick: u64, with_rsbi: bool) -> Option<Trend> {
        let recent = self.recent(now_tick);
        let duration_ms: i64 = recent.iter().map(|r| i64::from(r.duration_ms)).sum();
        if duration_ms == 0 {
            return None;
        }
        let exhaled: i64 = recent.iter().map(|r| r.exp_sum_mlpm_ms.max(0)).sum();
        let count = recent.len() as i64;
        let spontaneous = recent.iter().filter(|r| r.spontaneous).count() as i64;
        let per_minute =
            |count: i64| u32::try_from(div_round(count * 60_000, duration_ms)).unwrap_or(0);
        // 回数 = 数 × 60000 ÷ 時間(ms)。1 回換気量(L)= 合計 ÷ (60000 × 数 × 1000)。
        // RSBI = 回数 ÷ 1 回換気量 = 数² × 3.6 × 10¹² ÷ (時間 × 合計)
        let rsbi = (with_rsbi && exhaled > 0)
            .then(|| div_round(count * count * 3_600_000_000_000, duration_ms * exhaled))
            .and_then(|value| u32::try_from(value).ok());
        Some(Trend {
            // (mL/min × ms) ÷ ms = mL/min
            minute_volume_mlpm: u32::try_from(div_round(exhaled, duration_ms)).unwrap_or(0),
            rate_total_bpm: per_minute(count),
            rate_spont_bpm: per_minute(spontaneous),
            rsbi,
        })
    }

    pub fn hash_into(&self, h: &mut Fnv) {
        h.write_u64(i64::from(self.peak_ccm) as u64);
        h.write_u64(self.py_sum_ccm as u64);
        h.write_u64(self.ticks.into());
        h.write_u64(self.insp_ticks.into());
        h.write_u64(self.insp_sum_mlpm_ms as u64);
        h.write_u64(self.exp_sum_mlpm_ms as u64);
        h.write_u64(self.net_sum_mlpm_ms as u64);
        h.write_u64(self.insp_net_sum_mlpm_ms as u64);
        h.write_u64(self.bucket_sum_ccm as u64);
        h.write_u64(self.bucket_ticks.into());
        h.write_opt(self.full_bucket_sum_ccm.map(|v| v as u64));
        h.write_opt(self.pplat_ccm.map(|v| i64::from(v) as u64));
        h.write_u64(i64::from(self.exp_peak_mlpm) as u64);
        h.write_u64(i64::from(self.exp_last_mlpm) as u64);
        h.write_opt(self.port_sum_mlpm_ms.map(|v| v as u64));
        h.write_u64(self.exp_trace.len() as u64);
        for &value in &self.exp_trace {
            h.write_u64(value as u64);
        }
        h.write_u64(self.records.len() as u64);
        for record in &self.records {
            h.write_u64(record.end_tick);
            h.write_u64(record.duration_ms.into());
            h.write_u64(record.insp_ms.into());
            h.write_u64(record.exp_sum_mlpm_ms as u64);
            h.write_bool(record.spontaneous);
        }
        h.write_bool(self.last.is_some());
        if let Some(last) = &self.last {
            h.write_u64(i64::from(last.peak_ccm) as u64);
            h.write_u64(i64::from(last.mean_ccm) as u64);
            h.write_u64(i64::from(last.peep_ccm) as u64);
            h.write_u64(i64::from(last.vti_ml) as u64);
            h.write_u64(i64::from(last.vte_ml) as u64);
            h.write_u64(last.insp_ms.into());
            h.write_u64(last.exp_ms.into());
            h.write_opt(last.pplat_ccm.map(|v| i64::from(v) as u64));
            h.write_u64(i64::from(last.leak_ml) as u64);
            h.write_opt(last.leak_pct.map(u64::from));
            h.write_opt(last.exp_tau_ms.map(u64::from));
            h.write_opt(last.exp_end_flow_pct.map(u64::from));
            h.write_opt(last.total_leak_mlpm.map(|v| i64::from(v) as u64));
            h.write_opt(last.patient_leak_mlpm.map(|v| i64::from(v) as u64));
        }
    }
}

fn to_i32(value: i64) -> i32 {
    i32::try_from(value).unwrap_or(if value < 0 { i32::MIN } else { i32::MAX })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// リークの無い回路: 吸気では吸気弁の流量、呼気では呼気弁の流量が、Y ピースの流量と同じ
    fn sensed(py_ccm: i32, q_y_mlpm: i32) -> Sensed {
        Sensed {
            py_ccm,
            q_y_mlpm,
            q_in_mlpm: q_y_mlpm.max(0),
            q_ex_mlpm: (-q_y_mlpm).max(0),
            ..Sensed::default()
        }
    }

    /// 弁の流量を別に決める(リークのある回路)
    fn leaky(py_ccm: i32, q_y_mlpm: i32, q_in_mlpm: i32, q_ex_mlpm: i32) -> Sensed {
        Sensed {
            py_ccm,
            q_y_mlpm,
            q_in_mlpm,
            q_ex_mlpm,
            ..Sensed::default()
        }
    }

    /// 吸気 1 秒(30 L/min・圧 20)と呼気 2 秒(最初の 1 秒に −30 L/min・圧 5)の呼吸を 1 つ足す
    fn one_breath(monitor: &mut Monitor, end_tick: u64) -> BreathMeasure {
        for _ in 0..1000 {
            monitor.accumulate(true, &sensed(2000, 30_000));
        }
        for tick in 0..2000 {
            let flow = if tick < 1000 { -30_000 } else { 0 };
            monitor.accumulate(false, &sensed(500, flow));
        }
        monitor.finish_breath(end_tick, false)
    }

    #[test]
    fn one_breath_measures() {
        let mut monitor = Monitor::default();
        let m = one_breath(&mut monitor, 3000);
        assert_eq!(m.peak_ccm, 2000);
        assert_eq!(m.mean_ccm, 1000);
        assert_eq!(m.peep_ccm, 500);
        assert_eq!((m.vti_ml, m.vte_ml), (500, 500));
        assert_eq!((m.insp_ms, m.exp_ms, m.ie_ratio_x100), (1000, 2000, 200));
        // 500 mL ÷ 15 cmH2O = 33.33 mL/cmH2O
        assert_eq!(m.cdyn_ulpc, Some(33_333));
        assert_eq!(monitor.last(), Some(m));
        // 締めた後は、次の呼吸を 0 から数える
        assert_eq!(monitor.volume_ml(), 0.0);
    }

    /// プラトー圧・リーク・呼気の時定数
    #[test]
    fn plateau_leak_and_time_constant() {
        let mut monitor = Monitor::default();
        // 吸気 500 mL・呼気は一定の流量で 1 秒(500 mL)。63 % は 630 ms
        let m = one_breath(&mut monitor, 3000);
        assert_eq!(m.pplat_ccm, None);
        assert_eq!(m.leak_pct, Some(0));
        assert_eq!(m.exp_tau_ms, Some(630));

        // カフ漏れ: 吸気 500 mL・呼気 300 mL(200 mL が漏れた。呼気弁に戻ったのは 300 mL)。
        // プラトー圧は、覚えた呼吸にだけ付く
        for _ in 0..1000 {
            monitor.accumulate(true, &sensed(2000, 30_000));
        }
        monitor.set_plateau(1500);
        for tick in 0..2000 {
            let flow = if tick < 600 { -30_000 } else { 0 };
            monitor.accumulate(false, &sensed(500, flow));
        }
        let m = monitor.finish_breath(6000, false);
        assert_eq!((m.vti_ml, m.vte_ml), (500, 300));
        // 200 ÷ (200 + 300)
        assert_eq!((m.leak_ml, m.leak_pct), (200, Some(40)));
        assert_eq!(m.pplat_ccm, Some(1500));
        // 300 mL の 63 % = 189 mL は 378 ms
        assert_eq!(m.exp_tau_ms, Some(378));
        let next = one_breath(&mut monitor, 9000);
        assert_eq!(next.pplat_ccm, None);

        // 回路のリーク: Y ピースを通った量は吸気 500 mL・呼気 500 mL のままで、吸気弁が 100 mL 多く送り、
        // 呼気弁には 400 mL しか戻らない(200 mL が漏れた)。Y ピースの量の差には出ないが、リークの表示には出る
        for _ in 0..1000 {
            monitor.accumulate(true, &leaky(2000, 30_000, 36_000, 0));
        }
        for _ in 0..1000 {
            monitor.accumulate(false, &leaky(500, -30_000, 0, 24_000));
        }
        let m = monitor.finish_breath(11_000, false);
        assert_eq!((m.vti_ml, m.vte_ml), (500, 500));
        // 200 ÷ (200 + 500) = 28.6 %
        assert_eq!((m.leak_ml, m.leak_pct), (200, Some(29)));

        // 吐いた量が吸った量より多い(前の呼吸の残りを吐いた)ときのリークは 0
        for _ in 0..500 {
            monitor.accumulate(true, &sensed(2000, 30_000));
        }
        for _ in 0..1000 {
            monitor.accumulate(false, &sensed(500, -30_000));
        }
        let m = monitor.finish_breath(12_500, false);
        assert_eq!(
            (m.vti_ml, m.vte_ml, m.leak_ml, m.leak_pct),
            (250, 500, 0, Some(0))
        );
        // 回路外れ: 弁の流量が全部逃げる(Y ピースの流量は、呼気相でも患者の向き)。
        // 呼気の量は 0 で止め、リークは 100 %。吐いた量が 0 なら、時定数は無い
        for _ in 0..500 {
            monitor.accumulate(true, &leaky(0, 30_000, 30_000, 0));
        }
        for _ in 0..1000 {
            monitor.accumulate(false, &leaky(0, 6000, 6000, 0));
        }
        let m = monitor.finish_breath(14_000, false);
        assert_eq!(
            (m.vte_ml, m.leak_ml, m.leak_pct, m.exp_tau_ms),
            (0, 350, Some(100), None)
        );
        // 流量が無ければ(Y ピースをふさいで、弁も閉じている)、リークの割合は出さない
        monitor.accumulate(true, &sensed(2000, 0));
        for _ in 0..100 {
            monitor.accumulate(false, &sensed(2000, 0));
        }
        let m = monitor.finish_breath(14_101, false);
        assert_eq!((m.leak_ml, m.leak_pct), (0, None));
    }

    /// PEEP は、呼気の終わりの桶(満ちた桶 + 数えかけの桶)の平均
    #[test]
    fn peep_uses_the_last_buckets() {
        let mut monitor = Monitor::default();
        monitor.accumulate(true, &sensed(2000, 0));
        // 呼気 230 ms: 終わりの 80 ms(150〜229)だけ 600、その前は 900
        for tick in 0..230 {
            let py = if tick < 150 { 900 } else { 600 };
            monitor.accumulate(false, &sensed(py, 0));
        }
        assert_eq!(monitor.finish_breath(231, false).peep_ccm, 600);
        // 呼気が 50 ms より短ければ、あるだけの平均
        monitor.accumulate(true, &sensed(2000, 0));
        for _ in 0..20 {
            monitor.accumulate(false, &sensed(700, 0));
        }
        assert_eq!(monitor.finish_breath(252, false).peep_ccm, 700);
    }

    #[test]
    fn volume_waveform_follows_net_flow() {
        let mut monitor = Monitor::default();
        for _ in 0..500 {
            monitor.accumulate(true, &sensed(1500, 60_000));
        }
        assert_eq!(monitor.volume_ml(), 500.0);
        for _ in 0..250 {
            monitor.accumulate(false, &sensed(500, -60_000));
        }
        assert_eq!(monitor.volume_ml(), 250.0);
    }

    /// 分時換気量と呼吸回数: 3 秒の呼吸・500 mL なら 20 /分・10 L/min
    #[test]
    fn trend_from_finished_breaths() {
        let mut monitor = Monitor::default();
        assert_eq!(monitor.trend(0, false), None);
        for n in 1..=12 {
            one_breath(&mut monitor, n * 3000);
        }
        let trend = monitor
            .trend(36_000, false)
            .map(|t| (t.minute_volume_mlpm, t.rate_total_bpm, t.rate_spont_bpm));
        assert_eq!(trend, Some((10_000, 20, 0)));
        assert_eq!(monitor.trend(36_000, false).and_then(|t| t.rsbi), None);
        // RSBI = 20 /分 ÷ 0.5 L = 40
        assert_eq!(monitor.trend(36_000, true).and_then(|t| t.rsbi), Some(40));
        assert_eq!(monitor.mean_insp_ms(36_000), 1000);
        // 30 秒より古い記録は捨てている(4 つは残す)
        assert!(monitor.records.len() <= 11);
        // 30 秒の中に終わった呼吸が足りなければ、直近 4 呼吸から
        let later = monitor.trend(200_000, false).map(|t| t.rate_total_bpm);
        assert_eq!(later, Some(20));
    }

    /// 自発の回数は、自発呼吸として締めた呼吸だけを数える。呼気の途中の「吐いた量」も読める
    #[test]
    fn spontaneous_rate_and_running_exhaled_volume() {
        let mut monitor = Monitor::default();
        for n in 1..=4_u64 {
            for _ in 0..1000 {
                monitor.accumulate(true, &sensed(2000, 30_000));
            }
            for _ in 0..500 {
                monitor.accumulate(false, &sensed(500, -30_000));
            }
            // 0.5 秒で 250 mL 吐いた
            assert_eq!(monitor.exhaled_mlpm_ms(), 250 * 60_000);
            for _ in 0..1500 {
                monitor.accumulate(false, &sensed(500, -10_000));
            }
            monitor.finish_breath(n * 3000, n % 2 == 0);
        }
        let trend = monitor.trend(12_000, true).expect("値が無い");
        assert_eq!((trend.rate_total_bpm, trend.rate_spont_bpm), (20, 10));
    }

    /// ピーク圧が PEEP 以下・呼気の量が 0 以下なら、動的コンプライアンスは出さない
    #[test]
    fn no_dynamic_compliance_without_pressure_swing() {
        let mut monitor = Monitor::default();
        monitor.accumulate(true, &sensed(500, 0));
        for _ in 0..100 {
            monitor.accumulate(false, &sensed(500, 0));
        }
        assert_eq!(monitor.finish_breath(101, false).cdyn_ulpc, None);
    }
}
