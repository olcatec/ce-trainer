//! シナリオ(JSON)の形。単位は名前の末尾に書く(`_ms`・`_cv`・`_us`・`_uv`・`_ohm`)。

use serde::{Deserialize, Serialize};

use crate::error::SimError;

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Debrief {
    pub diagnosis: String,
    pub explanation: String,
    /// 機器・リードの問題(所見の正解)。書かなければ「異常なし」
    #[serde(default)]
    pub problem: crate::findings::Problem,
    /// 症例のもとにした文献・資料(コアは使わない)
    #[serde(default)]
    pub references: Vec<Reference>,
    /// 結果の解説の図の指定(画面だけが使う。コアは読まない。apps/web/src/sim/pacemaker/figures.ts)
    #[serde(default)]
    pub figures: Option<serde_json::Value>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Reference {
    pub title: String,
    pub url: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Scenario {
    pub id: String,
    pub version: u32,
    pub sim: String,
    /// 終了した後に画面が見せる解説(コアは使わない)
    pub debrief: Debrief,
    /// 機器が覚えている記録(自動測定の推移・イベント・電池)。
    /// インテロゲートの後のホームの画面が見せる。コアは使わない。形はスキーマで検査する。
    #[serde(default)]
    pub history: Option<serde_json::Value>,
    pub heart: HeartConfig,
    pub leads: Leads,
    pub device: DeviceConfig,
    pub rubric: Rubric,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct HeartConfig {
    /// 洞結節の周期
    pub sinus_cycle_ms: u32,
    /// 心房の不応期
    pub a_erp_ms: u32,
    pub av_block: AvBlock,
    /// 房室伝導時間(`av_block` が `none` のときに要る)
    #[serde(default)]
    pub av_conduction_ms: Option<u32>,
    /// 心室の不応期
    pub v_erp_ms: u32,
    /// 補充調律の周期。無ければ補充調律なし(ペースメーカ依存)
    #[serde(default)]
    pub escape_cycle_ms: Option<u32>,
    /// ペーシングで捕捉していた後の最初の補充収縮を遅らせる時間
    #[serde(default)]
    pub overdrive_suppression_ms: u32,
    /// 捕捉の後この時間の中に自己の興奮が届けばフュージョン
    pub fusion_window_ms: u32,
    /// 自己の興奮の後この時間の中の刺激は偽フュージョン
    pub pseudofusion_window_ms: u32,
    /// 心房の調律(洞調律・心房細動)
    #[serde(default)]
    pub atrial_rhythm: AtrialRhythm,
    /// 心房細動の f 波の間隔の範囲
    #[serde(default = "default_af_cycle")]
    pub af_cycle_ms: [u32; 2],
    /// 房室結節の不応期(心房細動のときの心室のレートを決める)。0 なら制限しない
    #[serde(default)]
    pub av_node_erp_ms: u32,
    /// 2 度房室ブロック: この数の心房の興奮ごとに 1 つが伝わらない(2 なら 2:1)
    #[serde(default)]
    pub block_every: Option<u32>,
    /// Wenckebach: 伝わるたびに延びる房室伝導時間
    #[serde(default = "default_wenckebach_increment")]
    pub wenckebach_increment_ms: u32,
    /// 室房(逆行性)伝導の時間。無ければ逆行性伝導なし
    #[serde(default)]
    pub va_conduction_ms: Option<u32>,
    /// 洞停止: この数の洞結節の拍ごとに、`sinus_pause_ms` だけ止まる
    #[serde(default)]
    pub sinus_pause_every: Option<u32>,
    #[serde(default)]
    pub sinus_pause_ms: u32,
    /// 速歩のときの洞結節の周期。無ければ活動に反応しない(変時性不全)
    #[serde(default)]
    pub sinus_cycle_active_ms: Option<u32>,
    /// 心室期外収縮(PVC): この数の心室の拍ごとに 1 つが PVC(2 なら二段脈・3 なら三段脈)。`pvc_percent` と一緒には書かない(エンジン 0.11.0)
    #[serde(default)]
    pub pvc_every: Option<u32>,
    /// 心室期外収縮: PVC でない心室の拍の後に、この確率(%)で PVC が出る(症例の種で決まる。エンジン 0.11.0)
    #[serde(default)]
    pub pvc_percent: Option<u32>,
    /// 心室期外収縮の連結期: 前の心室の拍から PVC までの時間(エンジン 0.11.0)
    #[serde(default = "default_pvc_coupling")]
    pub pvc_coupling_ms: u32,
}

fn default_pvc_coupling() -> u32 {
    450
}

fn default_af_cycle() -> [u32; 2] {
    [150, 250]
}

fn default_wenckebach_increment() -> u32 {
    60
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AtrialRhythm {
    #[default]
    Sinus,
    /// 心房細動
    Af,
    /// 洞停止(ずっと)。洞結節が興奮せず、心房は刺激か逆行性の興奮でだけ興奮する
    Arrest,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AvBlock {
    None,
    /// 2 度(Wenckebach): 伝導時間が延びていき、`block_every` ごとに 1 つ伝わらない
    Wenckebach,
    /// 2 度(Mobitz II・2:1): 伝導時間は一定で、`block_every` ごとに 1 つ伝わらない
    Mobitz2,
    Complete,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Leads {
    #[serde(default)]
    pub a: Option<Lead>,
    pub v: Lead,
}

/// 走らせている間に、心臓の設定の一部を変える(エピソードの保存波形を作るときに、発作の始まりを再現する)。
/// 書いた項目だけが変わる
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct HeartPatch {
    /// 心房の調律(洞調律・心房細動)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub atrial_rhythm: Option<AtrialRhythm>,
    /// 洞結節の周期(ms)。心房頻拍は短くする
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sinus_cycle_ms: Option<u32>,
    /// 心室の補充調律の周期(ms)。短くすると心室頻拍のように速くなる
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub escape_cycle_ms: Option<u32>,
    /// 房室結節の不応期(ms)。心房細動のときの心室のレートを決める
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub av_node_erp_ms: Option<u32>,
    /// 心房細動の f 波の間隔の範囲 [短い方, 長い方](ms)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub af_cycle_ms: Option<[u32; 2]>,
    /// 室房伝導の時間(ms)。長くすると逆行性の興奮が届かない(PMT の前の記録に使う)。0 なら室房伝導なし(エンジン 0.11.0)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub va_conduction_ms: Option<u32>,
    // ここから下はエンジン 0.11.0(バーチャルペースメーカプログラマで、走らせたまま心臓を変える)
    /// 房室ブロックの型。変えると、抜ける拍の数えと Wenckebach の延びをやり直す
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub av_block: Option<AvBlock>,
    /// 房室伝導時間(ms)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub av_conduction_ms: Option<u32>,
    /// 2 度房室ブロック: この数の心房の興奮ごとに 1 つが伝わらない
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub block_every: Option<u32>,
    /// Wenckebach: 伝わるたびに延びる房室伝導時間(ms)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub wenckebach_increment_ms: Option<u32>,
    /// 心房の不応期(ms)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub a_erp_ms: Option<u32>,
    /// 心室の不応期(ms)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub v_erp_ms: Option<u32>,
    /// 洞停止: この数の洞結節の拍ごとに止まる。0 なら洞停止なし
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sinus_pause_every: Option<u32>,
    /// 洞停止の長さ(ms)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sinus_pause_ms: Option<u32>,
    /// 速歩のときの洞結節の周期(ms)。0 なら活動に反応しない(変時性不全)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sinus_cycle_active_ms: Option<u32>,
    /// ペーシングで捕捉していた後の最初の補充収縮を遅らせる時間(ms)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub overdrive_suppression_ms: Option<u32>,
    /// 心室期外収縮: この数の心室の拍ごとに 1 つ。0 なら N 拍ごとの PVC なし
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pvc_every: Option<u32>,
    /// 心室期外収縮: PVC でない心室の拍の後に出る確率(%)。0 ならランダムの PVC なし
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pvc_percent: Option<u32>,
    /// 心室期外収縮の連結期(ms)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pvc_coupling_ms: Option<u32>,
}

/// 走らせている間に、リードの性質を変える(エンジン 0.11.0。バーチャルペースメーカプログラマ)。書いた項目だけが変わる。
/// 「なし」にできる信号(T 波・遠隔 R 波・クロストーク)は 0 で消す
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LeadPatch {
    pub chamber: crate::device::Chamber,
    /// 基電流(nA)。閾値を決める
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rheobase_na: Option<u32>,
    /// 時値(µs)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chronaxie_us: Option<u32>,
    /// リード抵抗(Ω)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub impedance_ohm: Option<u32>,
    /// P 波の波高(µV。心房リード)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub p_wave_uv: Option<u32>,
    /// R 波の波高(µV。心室リード)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub r_wave_uv: Option<u32>,
    /// T 波の大きさ(µV。心室リード)。0 で消す
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub t_wave_uv: Option<u32>,
    /// 遠隔 R 波の大きさ(µV。心房リード)。0 で消す
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub far_field_uv: Option<u32>,
    /// 心室の興奮から、心房リードが遠隔 R 波を拾うまでの時間(ms)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub far_field_delay_ms: Option<u32>,
    /// クロストークの大きさ(µV。心室リード)。0 で消す
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub crosstalk_uv: Option<u32>,
    /// 出力にかかわらず刺激が届かない確率(%)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub intermittent_failure_percent: Option<u32>,
    /// 心室期外収縮の波高(µV。心室リード)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pvc_r_wave_uv: Option<u32>,
}

/// 0 を「なし」として読む
fn nonzero(value: u32) -> Option<u32> {
    (value > 0).then_some(value)
}

impl Lead {
    /// 書いた項目だけを変える
    pub fn patch(&mut self, patch: &LeadPatch) {
        if let Some(value) = patch.rheobase_na {
            self.rheobase_na = value;
        }
        if let Some(value) = patch.chronaxie_us {
            self.chronaxie_us = value;
        }
        if let Some(value) = patch.impedance_ohm {
            self.impedance_ohm = value;
        }
        if let Some(value) = patch.p_wave_uv {
            self.p_wave_uv = Some(value);
        }
        if let Some(value) = patch.r_wave_uv {
            self.r_wave_uv = Some(value);
        }
        if let Some(value) = patch.t_wave_uv {
            self.t_wave_uv = nonzero(value);
        }
        if let Some(value) = patch.far_field_uv {
            self.far_field_uv = nonzero(value);
        }
        if let Some(value) = patch.far_field_delay_ms {
            self.far_field_delay_ms = value;
        }
        if let Some(value) = patch.crosstalk_uv {
            self.crosstalk_uv = nonzero(value);
        }
        if let Some(value) = patch.intermittent_failure_percent {
            self.intermittent_failure_percent = value;
        }
        if let Some(value) = patch.pvc_r_wave_uv {
            self.pvc_r_wave_uv = Some(value);
        }
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Lead {
    /// 基電流(nA)。パルス幅を十分に長くしたときに、捕捉に要る電流の下限(組織の性質)
    pub rheobase_na: u32,
    /// 時値(µs)
    pub chronaxie_us: u32,
    /// 閾値の電圧の上下この幅(0.01 V)の中は確率で捕捉する。0 なら閾値ちょうどで切り替わる
    pub capture_band_cv: u32,
    /// R 波の波高(µV)。心室リードに要る
    #[serde(default)]
    pub r_wave_uv: Option<u32>,
    /// P 波の波高(µV)。心房リードに要る
    #[serde(default)]
    pub p_wave_uv: Option<u32>,
    /// 心室リードが拾う T 波の大きさ(µV)。感度より大きいとオーバーセンシングになる
    #[serde(default)]
    pub t_wave_uv: Option<u32>,
    /// 心房リードが拾う心室の興奮(遠隔 R 波)の大きさ(µV)
    #[serde(default)]
    pub far_field_uv: Option<u32>,
    /// 心室の興奮から、心房リードが遠隔 R 波を拾うまでの時間(ms)。PVAB より遅いと感知される(エンジン 0.10.0)
    #[serde(default = "nominal::far_field_delay_ms")]
    pub far_field_delay_ms: u32,
    /// 心室リードが拾う心房の刺激のアーチファクト(クロストーク)の大きさ(µV)。心房の出力 3.5 V・0.4 ms のときの、
    /// 刺激の直後の値。出力(電圧とパルス幅)に比べて大きくなり、刺激から 60 ms で消える(エンジン 0.9.0)
    #[serde(default)]
    pub crosstalk_uv: Option<u32>,
    /// 出力にかかわらず、刺激が届かない確率(%)。リードの断線を表す
    #[serde(default)]
    pub intermittent_failure_percent: u32,
    /// 心室期外収縮のときに心室リードが拾う波高(µV)。無ければ `r_wave_uv` と同じ(エンジン 0.11.0)
    #[serde(default)]
    pub pvc_r_wave_uv: Option<u32>,
    /// リード抵抗(Ω)。刺激の電流 = 電圧 ÷ 抵抗
    pub impedance_ohm: u32,
}

/// 1 nA × 1 Ω = 1 nV。0.01 V = 10,000,000 nV
const NANOVOLTS_PER_CV: u64 = 10_000_000;

impl Lead {
    /// パルス幅ごとの閾値の電圧(0.01 V)。捕捉は電流で決まる(Lapicque: I = I_rh × (1 + 時値 / パルス幅))。
    /// 電圧を出すペースメーカでは、閾値の電圧 = 閾値の電流 × リード抵抗。抵抗が高い(断線など)ほど高い電圧が要る。
    /// 「流れる電流(電圧 ÷ 抵抗)≥ 閾値の電流」と同じことを、整数のまま 1 回の切り上げで求める。
    pub fn threshold_cv(&self, pulse_width_us: u32) -> u32 {
        let pw = u64::from(pulse_width_us.max(1));
        let nanovolts_times_pw = u64::from(self.rheobase_na)
            * (pw + u64::from(self.chronaxie_us))
            * u64::from(self.impedance_ohm.max(1));
        u32::try_from(nanovolts_times_pw.div_ceil(pw * NANOVOLTS_PER_CV)).unwrap_or(u32::MAX)
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DeviceConfig {
    pub mode: Mode,
    pub lower_rate_bpm: u32,
    pub v_amplitude_cv: u32,
    pub v_pulse_width_us: u32,
    pub v_sensitivity_uv: u32,
    /// ペースメーカの心室不応期
    pub vrp_ms: u32,
    /// 刺激の後のブランキング
    pub v_blank_ms: u32,
    #[serde(default = "nominal::a_amplitude_cv")]
    pub a_amplitude_cv: u32,
    #[serde(default = "nominal::a_pulse_width_us")]
    pub a_pulse_width_us: u32,
    #[serde(default = "nominal::a_sensitivity_uv")]
    pub a_sensitivity_uv: u32,
    /// 房室遅延(DDD。心房の刺激・感知から心室の刺激まで)
    #[serde(default = "nominal::av_delay_ms")]
    pub av_delay_ms: u32,
    /// 心室の出来事の後の心房不応期(DDD)
    #[serde(default = "nominal::pvarp_ms")]
    pub pvarp_ms: u32,
    /// 心室の出来事(刺激・感知)の後の心房のブランキング(PVAB。二腔と心房優先)。この間、心房は何も感知しない
    /// (不応期の感知 AR にもならず、モードスイッチにも数えない)。遠隔 R 波を拾わないために延ばす(エンジン 0.10.0)
    #[serde(default = "nominal::pvab_ms")]
    pub pvab_ms: u32,
    /// 心房の出来事の後の心房不応期(AAI)
    #[serde(default = "nominal::arp_ms")]
    pub arp_ms: u32,
    /// 心房の刺激の後のブランキング
    #[serde(default = "nominal::a_blank_ms")]
    pub a_blank_ms: u32,
    /// 心房に追従して心室を刺激する上限のレート(DDD)
    #[serde(default = "nominal::upper_rate_bpm")]
    pub upper_rate_bpm: u32,
    /// PV ディレイ(心房を感知してから心室を刺激するまで。DDD)
    #[serde(default = "nominal::pv_delay_ms")]
    pub pv_delay_ms: u32,
    #[serde(default)]
    pub rate_response: bool,
    #[serde(default = "nominal::max_sensor_rate_bpm")]
    pub max_sensor_rate_bpm: u32,
    /// 活動の閾値(1: 低い〜5: 高い)
    #[serde(default = "nominal::activity_threshold")]
    pub activity_threshold: u32,
    /// 反応の強さ(1〜16)
    #[serde(default = "nominal::response_factor")]
    pub response_factor: u32,
    #[serde(default = "nominal::reaction_time_s")]
    pub reaction_time_s: u32,
    #[serde(default = "nominal::recovery_time_min")]
    pub recovery_time_min: u32,
    /// オートモードスイッチ
    #[serde(default = "nominal::mode_switch")]
    pub mode_switch: bool,
    /// PVC 応答: 心房の出来事を挟まない心室の感知(PVC)の後だけ、PVARP を延ばす(エンジン 0.11.0)
    #[serde(default)]
    pub pvc_response: bool,
    /// PMT の停止: AS に追従した上限レートの VP が続いたら、1 拍だけ PVARP を延ばす(エンジン 0.11.0)
    #[serde(default)]
    pub pmt_intervention: bool,
    #[serde(default = "nominal::ams_detect_rate_bpm")]
    pub ams_detect_rate_bpm: u32,
    /// モードスイッチ中の下限レート
    #[serde(default = "nominal::ams_base_rate_bpm")]
    pub ams_base_rate_bpm: u32,
    /// 心室ペーシング抑制
    #[serde(default)]
    pub vp_min: crate::vpmin::VpMin,
    /// AV 延長サーチ型: 延ばした AV ディレイ
    #[serde(default = "nominal::av_search_extended_ms")]
    pub av_search_extended_ms: u32,
    /// AV 延長サーチ型: この数の心室の拍ごとに延ばして探す
    #[serde(default = "nominal::av_search_interval_beats")]
    pub av_search_interval_beats: u32,
    /// 心房優先型: DDD に切り替えてから、心房優先に戻して確かめるまでの時間(秒)
    #[serde(default = "nominal::ap_check_interval_s")]
    pub ap_check_interval_s: u32,
}

/// シナリオに書かなかったときの値
mod nominal {
    pub fn a_amplitude_cv() -> u32 {
        350
    }
    pub fn a_pulse_width_us() -> u32 {
        400
    }
    pub fn a_sensitivity_uv() -> u32 {
        500
    }
    pub fn av_delay_ms() -> u32 {
        180
    }
    pub fn pvarp_ms() -> u32 {
        250
    }
    pub fn arp_ms() -> u32 {
        250
    }
    /// 実機の既定の目安(2026-12-11 オーナー決定。FFS の研究の既定 100 ms)
    pub fn pvab_ms() -> u32 {
        100
    }
    pub fn far_field_delay_ms() -> u32 {
        30
    }
    pub fn a_blank_ms() -> u32 {
        30
    }
    pub fn upper_rate_bpm() -> u32 {
        130
    }
    pub fn sensing_margin_percent() -> u32 {
        200
    }
    pub fn score_threshold() -> bool {
        true
    }
    pub fn pv_delay_ms() -> u32 {
        150
    }
    pub fn max_sensor_rate_bpm() -> u32 {
        120
    }
    pub fn activity_threshold() -> u32 {
        3
    }
    pub fn response_factor() -> u32 {
        8
    }
    pub fn reaction_time_s() -> u32 {
        30
    }
    pub fn recovery_time_min() -> u32 {
        5
    }
    pub fn mode_switch() -> bool {
        true
    }
    pub fn ams_detect_rate_bpm() -> u32 {
        170
    }
    pub fn ams_base_rate_bpm() -> u32 {
        70
    }
    pub fn av_search_extended_ms() -> u32 {
        300
    }
    pub fn av_search_interval_beats() -> u32 {
        32
    }
    pub fn ap_check_interval_s() -> u32 {
        60
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, serde::Serialize)]
pub enum Mode {
    #[serde(rename = "AAI")]
    Aai,
    #[serde(rename = "VVI")]
    Vvi,
    #[serde(rename = "DDD")]
    Ddd,
    /// 非同期(感知しない)の心房の刺激
    #[serde(rename = "AOO")]
    Aoo,
    /// 非同期の心室の刺激
    #[serde(rename = "VOO")]
    Voo,
    /// 非同期の心房と心室の刺激
    #[serde(rename = "DOO")]
    Doo,
    /// 心房と心室を刺激・感知するが、心房に追従しない(モードスイッチの切り替え先)
    #[serde(rename = "DDI")]
    Ddi,
    /// 心房を刺激・感知し、心室は感知だけ。心室ペーシング抑制(心房優先型)の中だけで使う(選べない)
    #[serde(rename = "ADI")]
    Adi,
}

impl Mode {
    /// 心房を刺激するか
    pub fn uses_a(self) -> bool {
        matches!(
            self,
            Mode::Aai | Mode::Aoo | Mode::Ddd | Mode::Doo | Mode::Ddi | Mode::Adi
        )
    }

    /// 心室を刺激か感知するか
    pub fn uses_v(self) -> bool {
        self.paces_v() || self == Mode::Adi
    }

    /// 心室を刺激するか
    pub fn paces_v(self) -> bool {
        matches!(
            self,
            Mode::Vvi | Mode::Voo | Mode::Ddd | Mode::Doo | Mode::Ddi
        )
    }

    /// 機能の中だけで使い、利用者が選べないモード
    pub fn internal(self) -> bool {
        self == Mode::Adi
    }

    /// 自己の興奮を感知するか(非同期のモードは感知しない)
    pub fn senses(self) -> bool {
        matches!(
            self,
            Mode::Aai | Mode::Vvi | Mode::Ddd | Mode::Ddi | Mode::Adi
        )
    }

    /// 心房の後に房室遅延をおいて心室を刺激するか
    pub fn is_dual(self) -> bool {
        matches!(self, Mode::Ddd | Mode::Doo | Mode::Ddi)
    }

    pub fn code(self) -> u64 {
        match self {
            Mode::Aai => 1,
            Mode::Vvi => 2,
            Mode::Ddd => 3,
            Mode::Aoo => 4,
            Mode::Voo => 5,
            Mode::Doo => 6,
            Mode::Ddi => 7,
            Mode::Adi => 8,
        }
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Rubric {
    pub version: u32,
    pub threshold_tolerance_cv: u32,
    pub max_pause_ms: u32,
    pub safety_margin_percent: [u32; 2],
    /// 波高 ÷ 感度(%)の下限。これより小さいとアンダーセンシングの恐れ
    #[serde(default = "nominal::sensing_margin_percent")]
    pub sensing_margin_percent: u32,
    /// 閾値の正否を採点するか(断線などで閾値を正しく測れない症例では false。コアは使わない)
    #[serde(default = "nominal::score_threshold")]
    pub score_threshold: bool,
}

impl Scenario {
    pub fn from_json(json: &str) -> Result<Self, SimError> {
        let scenario: Scenario =
            serde_json::from_str(json).map_err(|e| SimError::Scenario(e.to_string()))?;
        scenario.check()?;
        Ok(scenario)
    }

    fn check(&self) -> Result<(), SimError> {
        let fail = |message: &str| Err(SimError::Scenario(message.to_string()));
        if self.sim != "pacemaker" {
            return fail("sim が pacemaker ではありません");
        }
        if self.heart.av_block != AvBlock::Complete && self.heart.av_conduction_ms.is_none() {
            return fail("房室伝導があるときは av_conduction_ms が要ります");
        }
        let second_degree = matches!(self.heart.av_block, AvBlock::Wenckebach | AvBlock::Mobitz2);
        if second_degree && self.heart.block_every.is_none_or(|n| n < 2) {
            return fail("2 度房室ブロックには 2 以上の block_every が要ります");
        }
        let [low, high] = self.heart.af_cycle_ms;
        if low == 0 || low > high {
            return fail("af_cycle_ms は [短い方, 長い方] にしてください");
        }
        if self.device.pvab_ms > self.device.pvarp_ms {
            return fail("pvab_ms は pvarp_ms 以下にしてください");
        }
        if self.leads.v.r_wave_uv.is_none() {
            return fail("心室リードには r_wave_uv が要ります");
        }
        match &self.leads.a {
            None if self.device.mode.uses_a() => {
                return fail("このモードには心房リードが要ります");
            }
            Some(lead) if lead.p_wave_uv.is_none() || lead.rheobase_na == 0 => {
                return fail("心房リードには p_wave_uv と基電流が要ります");
            }
            _ => {}
        }
        if self.heart.sinus_cycle_ms == 0 || self.heart.v_erp_ms == 0 {
            return fail("周期と不応期は 0 より大きくしてください");
        }
        if self
            .heart
            .escape_cycle_ms
            .is_some_and(|c| c <= self.heart.v_erp_ms)
        {
            return fail("escape_cycle_ms は v_erp_ms より長くしてください");
        }
        if self.heart.pvc_every.is_some() && self.heart.pvc_percent.is_some() {
            return fail("pvc_every と pvc_percent は、どちらか 1 つにしてください");
        }
        if self.heart.pvc_every.is_some_and(|n| n < 2)
            || self.heart.pvc_percent.is_some_and(|p| p == 0 || p > 100)
        {
            return fail("pvc_every は 2 以上、pvc_percent は 1〜100 にしてください");
        }
        let pvc = self.heart.pvc_every.is_some() || self.heart.pvc_percent.is_some();
        if pvc && self.heart.pvc_coupling_ms <= self.heart.v_erp_ms {
            return fail("pvc_coupling_ms は v_erp_ms より長くしてください");
        }
        if !(30..=200).contains(&self.device.lower_rate_bpm) {
            return fail("lower_rate_bpm は 30〜200 にしてください");
        }
        if self.device.v_pulse_width_us == 0 || self.leads.v.rheobase_na == 0 {
            return fail("パルス幅と基電流は 0 より大きくしてください");
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lead() -> Lead {
        Lead {
            rheobase_na: 673_076,
            chronaxie_us: 300,
            capture_band_cv: 0,
            r_wave_uv: Some(8000),
            p_wave_uv: None,
            t_wave_uv: None,
            far_field_uv: None,
            far_field_delay_ms: nominal::far_field_delay_ms(),
            crosstalk_uv: None,
            intermittent_failure_percent: 0,
            pvc_r_wave_uv: None,
            impedance_ohm: 520,
        }
    }

    /// docs/models/pacemaker.md の検証の表 8
    #[test]
    fn strength_duration_table() {
        let lead = lead();
        assert_eq!(lead.threshold_cv(200), 88);
        assert_eq!(lead.threshold_cv(400), 62);
        assert_eq!(lead.threshold_cv(1000), 46);
        assert_eq!(lead.threshold_cv(1500), 42);
    }

    #[test]
    fn threshold_falls_as_pulse_width_grows() {
        let lead = lead();
        let mut previous = u32::MAX;
        for pw in (50..=1500).step_by(50) {
            let threshold = lead.threshold_cv(pw);
            assert!(threshold <= previous);
            previous = threshold;
        }
    }

    /// 同じ組織(基電流)でも、リード抵抗が高いほど閾値の電圧は高い(電流で捕捉する)
    #[test]
    fn higher_impedance_needs_more_voltage() {
        let normal = lead();
        let double = Lead {
            impedance_ohm: 1040,
            ..lead()
        };
        let threshold = normal.threshold_cv(400);
        assert!((2 * threshold - 1..=2 * threshold).contains(&double.threshold_cv(400)));
    }
}
