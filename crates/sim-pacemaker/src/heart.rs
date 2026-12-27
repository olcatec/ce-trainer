//! 心臓のモデル。各部位が「次に興奮する刻み」と「不応期が終わる刻み」を持つ。
//! 仕様は docs/models/pacemaker.md。

use serde::Serialize;

pub use crate::atria::AOrigin;
use crate::atria::{Atria, AvNode};
use crate::hash::Fnv;
use crate::rng::Rng;
use crate::scenario::{AvBlock, HeartConfig, HeartPatch};

/// 心房細動の f 波のあとの、心房の局所の不応期
const AF_REFRACTORY_MS: u32 = 80;

/// 心室期外収縮が房室結節へ逆行性に入り込み(潜伏伝導)、心房の興奮を心室へ伝えない時間。
/// PVC の直後の洞の P 波が伝わらず、代償性の休止になる(エンジン 0.11.0)
const PVC_CONCEAL_MS: u64 = 400;

/// 心室の興奮の由来
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum VOrigin {
    /// 房室伝導(自己)
    Conducted,
    /// 補充調律(自己)
    Escape,
    /// ペーシングの捕捉
    Paced,
    /// ペーシングの捕捉と自己の興奮が重なった
    Fusion,
    /// 心室期外収縮(自己。エンジン 0.11.0)
    Premature,
}

impl VOrigin {
    pub fn is_intrinsic(self) -> bool {
        matches!(
            self,
            VOrigin::Conducted | VOrigin::Escape | VOrigin::Premature
        )
    }

    fn code(self) -> u64 {
        match self {
            VOrigin::Conducted => 1,
            VOrigin::Escape => 2,
            VOrigin::Paced => 3,
            VOrigin::Fusion => 4,
            VOrigin::Premature => 5,
        }
    }
}

/// 刺激の結果(心房では Capture と NoCapture の 2 種類だけを使う)
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum PaceOutcome {
    Capture,
    Fusion,
    Pseudofusion,
    NoCaptureRefractory,
    NoCaptureSubthreshold,
}

impl PaceOutcome {
    pub fn captured(self) -> bool {
        matches!(self, PaceOutcome::Capture | PaceOutcome::Fusion)
    }
}

/// 心房の興奮のもと(バーチャルペースメーカプログラマの絵のため)
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum AtrialSource {
    Sinus,
    Paced,
    Fibrillation,
    Retrograde,
}

/// 心房の興奮が房室結節でどうなったか
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum AvOutcome {
    /// 心室へ伝わる(着く刻みは `AtrialActivation::av_due`)
    Conducted,
    /// 房室結節で止まる(ブロック・房室結節の不応期)
    Blocked,
    /// 前の興奮がまだ房室結節を通っている
    Busy,
    /// 逆行性の興奮なので房室結節へは下りない
    None,
}

/// 心房の興奮 1 つ(エンジンが出来事にして出す。状態の比較には入れない)
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct AtrialActivation {
    pub tick: u64,
    pub source: AtrialSource,
    pub av: AvOutcome,
    pub av_due: Option<u64>,
}

/// 1 刻みの間に起きた自己の興奮
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct HeartTick {
    pub atrial: Option<AOrigin>,
    pub ventricular: Option<VOrigin>,
}

#[derive(Clone, Debug)]
pub struct Heart {
    cfg: HeartConfig,
    atria: Atria,
    av_node: AvNode,
    /// 逆行性の興奮が心房へ届く刻み
    retro_due: Option<u64>,
    /// 患者の活動(0: 安静・1: 歩行・2: 速歩)。洞結節のレートに効く
    activity: u32,
    a_refractory_until: u64,
    v_refractory_until: u64,
    conducted_due: Option<u64>,
    escape_due: Option<u64>,
    /// テストが差し込む自己の拍(昇順)
    scheduled_v: Vec<u64>,
    last_v: Option<(u64, VOrigin)>,
    /// まだ出来事にしていない心房の興奮(取り出すまでの一時置き)
    activations: Vec<AtrialActivation>,
    /// 心室期外収縮が出る刻み(エンジン 0.11.0)
    pvc_due: Option<u64>,
    /// N 拍ごとの PVC: 前の PVC の後の、PVC でない心室の拍の数
    pvc_count: u32,
    /// ランダムの PVC の乱数(ほかの乱数と別の並び)
    pvc_rng: Rng,
}

impl Heart {
    pub fn new(cfg: HeartConfig, seed: u64) -> Self {
        let escape_due = cfg.escape_cycle_ms.map(u64::from);
        Heart {
            atria: Atria::new(&cfg, seed),
            av_node: AvNode::default(),
            retro_due: None,
            activity: 0,
            cfg,
            a_refractory_until: 0,
            v_refractory_until: 0,
            conducted_due: None,
            escape_due,
            scheduled_v: Vec::new(),
            activations: Vec::new(),
            last_v: None,
            pvc_due: None,
            pvc_count: 0,
            pvc_rng: Rng::new(seed ^ 0x5851_f42d_4c95_7f2d),
        }
    }

    /// ランダムの PVC の並びは、操作の種ではなく症例ごとの種で決める(同じ症例なら、いつ開いても同じ並び)
    pub fn seed_pvc(&mut self, seed: u64) {
        self.pvc_rng = Rng::new(seed ^ 0x5851_f42d_4c95_7f2d);
    }

    pub fn pvc_enabled(&self) -> bool {
        self.cfg.pvc_every.is_some() || self.cfg.pvc_percent.is_some()
    }

    /// PVC でない心室の拍の後に、次の PVC を決める
    fn schedule_pvc(&mut self, t: u64) {
        let fire = if let Some(every) = self.cfg.pvc_every {
            self.pvc_count += 1;
            let fire = self.pvc_count + 1 >= every;
            if fire {
                self.pvc_count = 0;
            }
            fire
        } else if let Some(percent) = self.cfg.pvc_percent {
            self.pvc_rng.below(100) < percent
        } else {
            false
        };
        if fire {
            self.pvc_due = Some(t + u64::from(self.cfg.pvc_coupling_ms));
        }
    }

    /// この刻みの自己の興奮を進める
    pub fn tick(&mut self, t: u64) -> HeartTick {
        HeartTick {
            atrial: self.tick_atrium(t),
            ventricular: self.tick_ventricle(t),
        }
    }

    pub fn set_activity(&mut self, activity: u32) {
        self.activity = activity;
    }

    /// 変えた後の設定が、シナリオを読むときと同じ組み合わせの決まりを満たすか(エンジン 0.11.0)
    pub fn check_patch(&self, patch: &HeartPatch) -> Result<(), &'static str> {
        let block = patch.av_block.unwrap_or(self.cfg.av_block);
        let conduction = patch.av_conduction_ms.or(self.cfg.av_conduction_ms);
        if block != AvBlock::Complete && conduction.is_none() {
            return Err("房室伝導があるときは av_conduction_ms が要ります");
        }
        let every = patch.block_every.or(self.cfg.block_every);
        if matches!(block, AvBlock::Wenckebach | AvBlock::Mobitz2) && every.is_none_or(|n| n < 2) {
            return Err("2 度房室ブロックには 2 以上の block_every が要ります");
        }
        let escape = match patch.escape_cycle_ms {
            Some(cycle) => (cycle > 0).then_some(cycle),
            None => self.cfg.escape_cycle_ms,
        };
        let v_erp = patch.v_erp_ms.unwrap_or(self.cfg.v_erp_ms);
        if escape.is_some_and(|cycle| cycle <= v_erp) {
            return Err("escape_cycle_ms は v_erp_ms より長くしてください");
        }
        let every = patch
            .pvc_every
            .map_or(self.cfg.pvc_every, |n| (n > 0).then_some(n));
        let percent = patch
            .pvc_percent
            .map_or(self.cfg.pvc_percent, |p| (p > 0).then_some(p));
        if every.is_some() && percent.is_some() {
            return Err("pvc_every と pvc_percent は、どちらか 1 つにしてください");
        }
        if every.is_some_and(|n| n < 2) {
            return Err("pvc_every は 2 以上にしてください");
        }
        let coupling = patch.pvc_coupling_ms.unwrap_or(self.cfg.pvc_coupling_ms);
        if (every.is_some() || percent.is_some()) && coupling <= v_erp {
            return Err("pvc_coupling_ms は v_erp_ms より長くしてください");
        }
        Ok(())
    }

    /// 走らせている間に、設定の一部を変える(書いた項目だけ。先に `check_patch` で確かめる)。
    /// `activity` はいまの患者の活動(洞の周期を決め直すのに使う)
    pub fn patch(&mut self, t: u64, patch: &HeartPatch, activity: u32) {
        self.activity = activity;
        if let Some(rhythm) = patch.atrial_rhythm {
            self.cfg.atrial_rhythm = rhythm;
        }
        if let Some(cycle) = patch.sinus_cycle_ms {
            self.cfg.sinus_cycle_ms = cycle;
        }
        if let Some(erp) = patch.av_node_erp_ms {
            self.cfg.av_node_erp_ms = erp;
        }
        if let Some(cycle) = patch.af_cycle_ms {
            self.cfg.af_cycle_ms = cycle;
        }
        if let Some(va) = patch.va_conduction_ms {
            // 0 は室房伝導なし(エンジン 0.11.0)
            self.cfg.va_conduction_ms = (va > 0).then_some(va);
            self.retro_due = None;
        }
        if let Some(cycle) = patch.escape_cycle_ms {
            // 0 は補充調律なし(エンジン 0.11.0)。速くした補充調律は、すぐに次の周期から出す
            self.cfg.escape_cycle_ms = (cycle > 0).then_some(cycle);
            self.escape_due = self.cfg.escape_cycle_ms.map(|c| t + u64::from(c));
        }
        // ここから下はエンジン 0.11.0(バーチャルペースメーカプログラマ)
        let conduction_changed = patch.av_block.is_some()
            || patch.block_every.is_some()
            || patch.wenckebach_increment_ms.is_some()
            || patch.av_conduction_ms.is_some();
        if let Some(block) = patch.av_block {
            self.cfg.av_block = block;
        }
        if let Some(conduction) = patch.av_conduction_ms {
            self.cfg.av_conduction_ms = Some(conduction);
        }
        if let Some(every) = patch.block_every {
            self.cfg.block_every = Some(every);
        }
        if let Some(increment) = patch.wenckebach_increment_ms {
            self.cfg.wenckebach_increment_ms = increment;
        }
        if conduction_changed {
            // 抜ける拍の数えと Wenckebach の延びをやり直す。いま伝わっている興奮はそのまま届ける
            self.av_node.restart_block();
        }
        if let Some(erp) = patch.a_erp_ms {
            self.cfg.a_erp_ms = erp;
        }
        if let Some(erp) = patch.v_erp_ms {
            self.cfg.v_erp_ms = erp;
        }
        if let Some(every) = patch.sinus_pause_every {
            self.cfg.sinus_pause_every = (every > 0).then_some(every);
        }
        if let Some(pause) = patch.sinus_pause_ms {
            self.cfg.sinus_pause_ms = pause;
        }
        // 洞停止を変えたら、いま止まっている分は打ち切る(次の興奮の予定はそのまま)
        if patch.sinus_pause_every.is_some() || patch.sinus_pause_ms.is_some() {
            self.atria.end_arrest(t, &self.cfg, activity);
        }
        if let Some(active) = patch.sinus_cycle_active_ms {
            self.cfg.sinus_cycle_active_ms = (active > 0).then_some(active);
        }
        let pvc_changed = patch.pvc_every.is_some()
            || patch.pvc_percent.is_some()
            || patch.pvc_coupling_ms.is_some();
        if let Some(every) = patch.pvc_every {
            self.cfg.pvc_every = (every > 0).then_some(every);
        }
        if let Some(percent) = patch.pvc_percent {
            self.cfg.pvc_percent = (percent > 0).then_some(percent);
        }
        if let Some(coupling) = patch.pvc_coupling_ms {
            self.cfg.pvc_coupling_ms = coupling;
        }
        if pvc_changed {
            // 数えをやり直し、予定の PVC は捨てる(次の心室の拍から新しい出方で出す)
            self.pvc_count = 0;
            self.pvc_due = None;
        }
        // 洞の次の興奮は、周期の項目をすべて当ててから決め直す(歩行・速歩の周期を変えたのは、動いているときだけ)
        let active_changed = patch.sinus_cycle_active_ms.is_some() && activity > 0;
        if patch.sinus_cycle_ms.is_some() || active_changed {
            self.atria.reset_sinus(t, &self.cfg, activity);
        }
        if let Some(suppression) = patch.overdrive_suppression_ms {
            self.cfg.overdrive_suppression_ms = suppression;
        }
    }

    fn tick_atrium(&mut self, t: u64) -> Option<AOrigin> {
        // 逆行性の興奮は、心房が不応期でなければ心房を興奮させ、洞結節をやり直させる
        if self.retro_due.is_some_and(|due| due <= t) {
            self.retro_due = None;
            if t >= self.a_refractory_until {
                self.depolarize_a(t, AOrigin::Retrograde, false);
                self.atria.reset_sinus(t, &self.cfg, self.activity);
                return Some(AOrigin::Retrograde);
            }
        }
        let origin = self.atria.due(t, &self.cfg, self.activity)?;
        if t < self.a_refractory_until {
            return None;
        }
        self.depolarize_a(t, origin, false);
        Some(origin)
    }

    /// 心房が興奮する。逆行性の興奮でなければ、房室結節を通って心室へ伝わりうる
    fn depolarize_a(&mut self, t: u64, origin: AOrigin, paced: bool) {
        let erp = if origin == AOrigin::Fibrillation {
            self.cfg.a_erp_ms.min(AF_REFRACTORY_MS)
        } else {
            self.cfg.a_erp_ms
        };
        self.a_refractory_until = t + u64::from(erp);
        let source = match origin {
            _ if paced => AtrialSource::Paced,
            AOrigin::Sinus => AtrialSource::Sinus,
            AOrigin::Fibrillation => AtrialSource::Fibrillation,
            AOrigin::Retrograde => AtrialSource::Retrograde,
        };
        let mut activation = AtrialActivation {
            tick: t,
            source,
            av: AvOutcome::None,
            av_due: None,
        };
        if origin == AOrigin::Retrograde {
            self.activations.push(activation);
            return;
        }
        if self.conducted_due.is_some() {
            activation.av = AvOutcome::Busy;
            self.activations.push(activation);
            return;
        }
        let jitter = if origin == AOrigin::Fibrillation {
            self.atria.jitter(self.cfg.av_node_erp_ms / 2)
        } else {
            0
        };
        self.conducted_due = self.av_node.conduct(t, &self.cfg, jitter);
        activation.av = if self.conducted_due.is_some() {
            AvOutcome::Conducted
        } else {
            AvOutcome::Blocked
        };
        activation.av_due = self.conducted_due;
        self.activations.push(activation);
    }

    /// 前に取り出してから後の心房の興奮
    pub fn take_activations(&mut self) -> Vec<AtrialActivation> {
        std::mem::take(&mut self.activations)
    }

    /// 心房へ刺激する。捕捉すると洞結節をリセットし、房室伝導があれば心室へ伝わる。
    pub fn pace_a(&mut self, t: u64, suprathreshold: bool) -> PaceOutcome {
        if t < self.a_refractory_until {
            return PaceOutcome::NoCaptureRefractory;
        }
        if !suprathreshold {
            return PaceOutcome::NoCaptureSubthreshold;
        }
        self.depolarize_a(t, AOrigin::Sinus, true);
        self.atria.reset_sinus(t, &self.cfg, self.activity);
        PaceOutcome::Capture
    }

    fn tick_ventricle(&mut self, t: u64) -> Option<VOrigin> {
        let conducted = self.conducted_due.is_some_and(|due| due <= t);
        if conducted {
            self.conducted_due = None;
        }
        let before = self.scheduled_v.len();
        self.scheduled_v.retain(|&due| due > t);
        let scheduled = self.scheduled_v.len() != before;
        let escape = self.escape_due.is_some_and(|due| due <= t);
        let premature = self.pvc_due.is_some_and(|due| due <= t);
        if premature {
            self.pvc_due = None;
        }

        if !(conducted || scheduled || escape || premature) || !self.v_excitable(t) {
            return None;
        }
        let origin = if conducted || scheduled {
            VOrigin::Conducted
        } else if premature {
            VOrigin::Premature
        } else {
            VOrigin::Escape
        };
        self.depolarize_v(t, origin);
        Some(origin)
    }

    pub fn v_excitable(&self, t: u64) -> bool {
        t >= self.v_refractory_until
    }

    fn depolarize_v(&mut self, t: u64, origin: VOrigin) {
        // 補充調律より速く刺激していたとき(オーバードライブ)だけ、次の補充収縮を遅らせる。
        // 補充調律より遅いレートで刺激していれば、補充収縮はいつもの周期で出る
        let previous = self.last_v.map_or(0, |(at, _)| at);
        let overdriven = self
            .cfg
            .escape_cycle_ms
            .is_some_and(|cycle| t - previous < u64::from(cycle));
        self.v_refractory_until = t + u64::from(self.cfg.v_erp_ms);
        self.last_v = Some((t, origin));
        let suppression = if origin.is_intrinsic() || !overdriven {
            0
        } else {
            u64::from(self.cfg.overdrive_suppression_ms)
        };
        self.escape_due = self
            .cfg
            .escape_cycle_ms
            .map(|cycle| t + u64::from(cycle) + suppression);
        // 房室結節を通って来た興奮でなければ、心房へ逆行性に伝わりうる。
        // 心房の興奮が房室結節を順行性に通っている途中なら、ぶつかって逆行性には伝わらない(エンジン 0.11.0)
        let antegrade_in_flight = self.conducted_due.is_some_and(|due| due > t);
        // ぶつかった順行性の興奮も心室へは届かない。不応期の中に届く分は前から捨てられるので、
        // 不応期の後に届く分だけを消す(長い房室伝導で、心室の拍の直後に自己の QRS が出ないように)
        if origin != VOrigin::Conducted
            && self
                .conducted_due
                .is_some_and(|due| due >= self.v_refractory_until)
        {
            self.conducted_due = None;
        }
        if origin != VOrigin::Conducted
            && !antegrade_in_flight
            && let Some(va) = self.cfg.va_conduction_ms
        {
            self.retro_due = Some(t + u64::from(va));
        }
        // 心室の拍が来たら、予定の PVC はやり直す(連結期は直前の心室の拍から数える)
        self.pvc_due = None;
        if origin == VOrigin::Premature {
            self.av_node.conceal(t + PVC_CONCEAL_MS);
        } else if self.pvc_enabled() {
            self.schedule_pvc(t);
        }
    }

    /// `t` より後、`t + window` までに自己の興奮が届くか
    fn intrinsic_v_within(&self, t: u64, window: u64) -> bool {
        let hit = |due: u64| due > t && due <= t + window;
        self.conducted_due.is_some_and(hit)
            || self.escape_due.is_some_and(hit)
            || self.pvc_due.is_some_and(hit)
            || self.scheduled_v.iter().any(|&due| hit(due))
    }

    /// 心室へ刺激する。`suprathreshold` は出力が閾値以上か。
    pub fn pace_v(&mut self, t: u64, suprathreshold: bool) -> PaceOutcome {
        let on_intrinsic = self.last_v.is_some_and(|(at, origin)| {
            origin.is_intrinsic() && t - at <= u64::from(self.cfg.pseudofusion_window_ms)
        });
        if on_intrinsic {
            return PaceOutcome::Pseudofusion;
        }
        if !self.v_excitable(t) {
            return PaceOutcome::NoCaptureRefractory;
        }
        if !suprathreshold {
            return PaceOutcome::NoCaptureSubthreshold;
        }
        if self.intrinsic_v_within(t, u64::from(self.cfg.fusion_window_ms)) {
            self.depolarize_v(t, VOrigin::Fusion);
            PaceOutcome::Fusion
        } else {
            self.depolarize_v(t, VOrigin::Paced);
            PaceOutcome::Capture
        }
    }

    /// テスト用: 指定した刻みに自己の心室の拍を差し込む
    pub fn schedule_v_beat(&mut self, tick: u64) {
        self.scheduled_v.push(tick);
        self.scheduled_v.sort_unstable();
    }

    pub fn hash_into(&self, h: &mut Fnv) {
        self.atria.hash_into(h);
        self.av_node.hash_into(h);
        h.write_opt(self.retro_due);
        h.write_u64(u64::from(self.activity));
        h.write_u64(self.a_refractory_until);
        h.write_u64(self.v_refractory_until);
        h.write_opt(self.conducted_due);
        h.write_opt(self.escape_due);
        h.write_u64(self.scheduled_v.len() as u64);
        for &due in &self.scheduled_v {
            h.write_u64(due);
        }
        match self.last_v {
            None => h.write_u64(0),
            Some((at, origin)) => {
                h.write_u64(origin.code());
                h.write_u64(at);
            }
        }
        // PVC の無い症例のハッシュは、PVC を足す前と同じにする
        if self.pvc_enabled() || self.pvc_due.is_some() {
            h.write_opt(self.pvc_due);
            h.write_u64(u64::from(self.pvc_count));
            self.pvc_rng.hash_into(h);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    use crate::scenario::AvBlock;

    fn config(av_block: AvBlock, escape_cycle_ms: Option<u32>) -> HeartConfig {
        let block = match av_block {
            AvBlock::None => "none",
            AvBlock::Wenckebach => "wenckebach",
            AvBlock::Mobitz2 => "mobitz2",
            AvBlock::Complete => "complete",
        };
        let escape =
            escape_cycle_ms.map_or(String::new(), |c| format!(r#","escape_cycle_ms":{c}"#));
        serde_json::from_str(&format!(
            r#"{{"sinus_cycle_ms":800,"a_erp_ms":200,"av_block":"{block}","av_conduction_ms":160,
                "v_erp_ms":250,"overdrive_suppression_ms":1000,"fusion_window_ms":40,
                "pseudofusion_window_ms":40{escape}}}"#
        ))
        .expect("心臓の設定")
    }

    fn v_beats(heart: &mut Heart, until: u64) -> Vec<(u64, VOrigin)> {
        (0..until)
            .filter_map(|t| heart.tick(t).ventricular.map(|origin| (t, origin)))
            .collect()
    }

    #[test]
    fn sinus_conducts_with_av_delay() {
        let mut heart = Heart::new(config(AvBlock::None, None), 1);
        let beats = v_beats(&mut heart, 2500);
        assert_eq!(
            beats,
            vec![
                (560, VOrigin::Conducted),
                (1360, VOrigin::Conducted),
                (2160, VOrigin::Conducted)
            ]
        );
    }

    #[test]
    fn complete_block_shows_escape_rhythm() {
        let mut heart = Heart::new(config(AvBlock::Complete, Some(1500)), 1);
        let beats = v_beats(&mut heart, 5000);
        assert_eq!(
            beats,
            vec![
                (1500, VOrigin::Escape),
                (3000, VOrigin::Escape),
                (4500, VOrigin::Escape)
            ]
        );
    }

    #[test]
    fn complete_block_without_escape_is_asystole() {
        let mut heart = Heart::new(config(AvBlock::Complete, None), 1);
        assert!(v_beats(&mut heart, 10_000).is_empty());
    }

    #[test]
    fn escape_after_pacing_waits_for_overdrive_suppression() {
        let mut heart = Heart::new(config(AvBlock::Complete, Some(1500)), 1);
        for t in 0..=1000 {
            heart.tick(t);
        }
        assert_eq!(heart.pace_v(1000, true), PaceOutcome::Capture);
        let beats: Vec<_> = (1001..6000)
            .filter_map(|t| heart.tick(t).ventricular.map(|o| (t, o)))
            .collect();
        // 捕捉から 1500 + 1000 ms 後に最初の補充収縮、その後は 1500 ms ごと
        assert_eq!(
            beats,
            vec![(3500, VOrigin::Escape), (5000, VOrigin::Escape)]
        );
    }

    #[test]
    fn slow_pacing_does_not_suppress_escape() {
        let mut heart = Heart::new(config(AvBlock::Complete, Some(1500)), 1);
        for t in 0..=1000 {
            heart.tick(t);
        }
        // 1000 ms(補充調律より速い)で捕捉 → 次の補充収縮は 1500 + 1000 ms 後
        assert_eq!(heart.pace_v(1000, true), PaceOutcome::Capture);
        for t in 1001..=3000 {
            assert!(heart.tick(t).ventricular.is_none());
        }
        // 2000 ms(補充調律より遅い)で捕捉 → 次の補充収縮は 1500 ms 後
        assert_eq!(heart.pace_v(3000, true), PaceOutcome::Capture);
        let beats: Vec<_> = (3001..5000)
            .filter_map(|t| heart.tick(t).ventricular.map(|o| (t, o)))
            .collect();
        assert_eq!(beats, vec![(4500, VOrigin::Escape)]);
    }

    #[test]
    fn pace_outcomes() {
        let mut heart = Heart::new(config(AvBlock::Complete, None), 1);
        assert_eq!(heart.pace_v(100, false), PaceOutcome::NoCaptureSubthreshold);
        assert_eq!(heart.pace_v(200, true), PaceOutcome::Capture);
        // 捕捉の後の不応期(250 ms)の中
        assert_eq!(heart.pace_v(300, true), PaceOutcome::NoCaptureRefractory);
        assert_eq!(heart.pace_v(450, true), PaceOutcome::Capture);
    }

    #[test]
    fn atrial_capture_resets_sinus_and_conducts() {
        let mut heart = Heart::new(config(AvBlock::None, None), 1);
        // 洞結節は 400 に出る予定。300 の刺激が捕捉して、洞結節を 1100 へ遅らせる
        for t in 0..300 {
            heart.tick(t);
        }
        assert_eq!(heart.pace_a(300, true), PaceOutcome::Capture);
        assert_eq!(heart.pace_a(400, true), PaceOutcome::NoCaptureRefractory);
        let events: Vec<_> = (301..1200)
            .filter_map(|t| {
                let beat = heart.tick(t);
                (beat.atrial.is_some() || beat.ventricular.is_some()).then_some((t, beat))
            })
            .collect();
        assert_eq!(events.len(), 2);
        // 捕捉の 160 ms 後に心室へ伝わる
        assert_eq!(events[0].0, 460);
        assert_eq!(events[0].1.ventricular, Some(VOrigin::Conducted));
        assert_eq!(events[1].0, 1100);
        assert!(events[1].1.atrial.is_some());
    }

    #[test]
    fn subthreshold_atrial_pace_leaves_sinus_alone() {
        let mut heart = Heart::new(config(AvBlock::Complete, None), 1);
        assert_eq!(heart.pace_a(100, false), PaceOutcome::NoCaptureSubthreshold);
        let atrial: Vec<_> = (0..900)
            .filter(|&t| heart.tick(t).atrial.is_some())
            .collect();
        assert_eq!(atrial, vec![400]);
    }

    #[test]
    fn pace_just_after_intrinsic_beat_is_pseudofusion() {
        let mut heart = Heart::new(config(AvBlock::Complete, None), 1);
        heart.schedule_v_beat(980);
        for t in 0..1000 {
            heart.tick(t);
        }
        assert_eq!(heart.pace_v(1000, true), PaceOutcome::Pseudofusion);
    }

    #[test]
    fn pace_just_before_intrinsic_beat_is_fusion() {
        let mut heart = Heart::new(config(AvBlock::Complete, None), 1);
        heart.schedule_v_beat(1030);
        for t in 0..1000 {
            heart.tick(t);
        }
        assert_eq!(heart.pace_v(1000, true), PaceOutcome::Fusion);
        // 差し込んだ拍は不応期に当たって出ない
        let later: Vec<_> = (1001..1300)
            .filter_map(|t| heart.tick(t).ventricular)
            .collect();
        assert!(later.is_empty());
    }

    /// 長い房室伝導の途中で心室を刺激したら、順行性の興奮はぶつかって消え、刺激の後に自己の QRS は出ない
    #[test]
    fn pace_during_long_av_conduction_cancels_the_conducted_beat() {
        let mut cfg = config(AvBlock::None, None);
        cfg.av_conduction_ms = Some(450);
        let mut heart = Heart::new(cfg, 1);
        // 洞は 400 ms に興奮し、伝わると 850 ms に届く。550 ms に心室を刺激する
        for t in 0..550 {
            assert_eq!(heart.tick(t).ventricular, None);
        }
        assert_eq!(heart.pace_v(550, true), PaceOutcome::Capture);
        let later: Vec<_> = (551..1100)
            .filter_map(|t| heart.tick(t).ventricular)
            .collect();
        assert!(later.is_empty());
    }

    /// エピソードの始まり: 走らせている間に心房細動・速い補充調律(心室頻拍の代わり)に変えられる
    #[test]
    fn patch_switches_rhythm_while_running() {
        use crate::scenario::{AtrialRhythm, HeartPatch};
        // 心房細動: 変える前は洞調律(800 ms ごと)、変えた後は f 波(250 ms より短い間隔)
        let mut heart = Heart::new(config(AvBlock::None, None), 1);
        let before = (0..4000)
            .filter(|&t| heart.tick(t).atrial.is_some())
            .count();
        heart.patch(
            4000,
            &HeartPatch {
                atrial_rhythm: Some(AtrialRhythm::Af),
                ..HeartPatch::default()
            },
            0,
        );
        let after = (4000..8000)
            .filter(|&t| heart.tick(t).atrial == Some(AOrigin::Fibrillation))
            .count();
        assert!(before <= 5);
        assert!(after >= 16);

        // 完全房室ブロックの補充調律を 340 ms にすると、およそ 176 /分になる
        let mut heart = Heart::new(config(AvBlock::Complete, Some(1500)), 1);
        let _ = v_beats(&mut heart, 3000);
        heart.patch(
            3000,
            &HeartPatch {
                escape_cycle_ms: Some(340),
                ..HeartPatch::default()
            },
            0,
        );
        let fast = (3000..6400)
            .filter(|&t| heart.tick(t).ventricular == Some(VOrigin::Escape))
            .count();
        // 3340・3680・…・6060 ms の 9 拍
        assert_eq!(fast, 9);
    }
}
