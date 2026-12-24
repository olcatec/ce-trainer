//! 症例の解説(`debrief`)と所見(docs/models/ventilator.md「所見」)。
//!
//! 所見の問いは 3 つ(いちばんの問題の場所・何が起きていたか 1〜2 個・同調の問題を全部)。正解は症例の
//! `debrief.findings` に書き、読み込みのときに途中の出来事と食い違わないかを検査する。コアは点を付けない。

use serde::de::IgnoredAny;
use serde::{Deserialize, Serialize};

use crate::error::SimError;
use crate::hash::Fnv;
use crate::incident::config::Change;
use crate::scenario::{Kind, Scenario, fail};

/// 問 1: いちばんの問題はどこにあるか
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Location {
    /// 肺
    Lung,
    /// 気道
    Airway,
    /// チューブと回路
    TubeCircuit,
    /// 胸腔
    Pleura,
    /// 人工呼吸器の設定
    Settings,
    /// 患者の吸気努力
    Effort,
    /// 電源・ガスの供給(2026-12-16。番号がずれないよう後ろに足す)
    Supply,
}

impl Location {
    fn code(self) -> u64 {
        self as u64 + 1
    }
}

/// 問 2: 何が起きていたか(1〜2 個)
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Problem {
    /// 1 回換気量が大きすぎる
    ExcessiveVt,
    /// PEEP が足りず肺がつぶれる
    Derecruitment,
    /// 内因性 PEEP
    AutoPeep,
    /// 気管支攣縮
    Bronchospasm,
    /// 痰による狭窄
    Secretions,
    /// 片肺挿管
    MainstemIntubation,
    /// 緊張性気胸
    TensionPneumothorax,
    /// カフ漏れ
    CuffLeak,
    /// 回路のリーク(回路外れを含む)
    CircuitLeak,
    /// 回路の水
    CircuitWater,
    /// 人工鼻・フィルターの目詰まり
    HmeFilterClog,
    /// 換気が足りない
    Hypoventilation,
    /// 換気が多すぎる
    Hyperventilation,
    /// 酸素化が足りない
    Hypoxemia,
    /// サポートが多すぎる
    OverSupport,
    /// サポートが足りない
    UnderSupport,
    /// 離脱できる
    ReadyToWean,
    /// 離脱できない
    NotReadyToWean,
    /// マスクのリーク(NPPV)
    MaskLeak,
    /// 異常なし
    None,
    /// 回路の誤接続(加温加湿器が呼気の枝。2026-12-16。番号がずれないよう後ろに足す)
    Misconnection,
    /// 停電(電源断・バッテリー駆動)
    PowerFailure,
    /// 酸素の供給の途絶(配管の外れ)
    GasSupplyFailure,
}

impl Problem {
    fn code(self) -> u64 {
        self as u64 + 1
    }
}

/// 問 3: 同調の問題(あるものを全部)。種類は、指標の非同調の数え(`SyncMetrics`)と同じ
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Asynchrony {
    /// なし
    None,
    /// 無効な吸気努力
    IneffectiveEffort,
    /// ダブルトリガー
    DoubleTrigger,
    /// オートトリガー
    AutoTrigger,
    /// 終了が早い
    EarlyCycle,
    /// 終了が遅い
    LateCycle,
    /// 吸気流量の不足
    FlowStarvation,
}

impl Asynchrony {
    fn code(self) -> u64 {
        self as u64 + 1
    }
}

/// 所見(正解・回答で同じ形)
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Findings {
    pub location: Location,
    /// 1〜2 個。`none` は 1 つだけで書く
    pub problems: Vec<Problem>,
    /// 1 個以上。`none` は 1 つだけで書く
    pub asynchrony: Vec<Asynchrony>,
}

impl Findings {
    /// 選び方の検査(個数・重なり・「なし」はひとつだけ)
    pub fn check_shape(&self) -> Result<(), String> {
        if !(1..=2).contains(&self.problems.len()) {
            return Err("problems は 1〜2 個にしてください".to_string());
        }
        if self.problems.len() == 2 && self.problems[0] == self.problems[1] {
            return Err("problems が重なっています".to_string());
        }
        if self.problems.len() > 1 && self.problems.contains(&Problem::None) {
            return Err("problems の none は、ほかと一緒に選べません".to_string());
        }
        if self.asynchrony.is_empty() {
            return Err("asynchrony は 1 個以上にしてください(無ければ none)".to_string());
        }
        for (index, kind) in self.asynchrony.iter().enumerate() {
            if self.asynchrony[..index].contains(kind) {
                return Err("asynchrony が重なっています".to_string());
            }
        }
        if self.asynchrony.len() > 1 && self.asynchrony.contains(&Asynchrony::None) {
            return Err("asynchrony の none は、ほかと一緒に選べません".to_string());
        }
        Ok(())
    }

    /// 正解と同じか(問 2・問 3 は並びを問わない)
    pub fn matches(&self, other: &Findings) -> bool {
        let sorted = |list: &[Problem]| {
            let mut list = list.to_vec();
            list.sort();
            list
        };
        let sorted_async = |list: &[Asynchrony]| {
            let mut list = list.to_vec();
            list.sort();
            list
        };
        self.location == other.location
            && sorted(&self.problems) == sorted(&other.problems)
            && sorted_async(&self.asynchrony) == sorted_async(&other.asynchrony)
    }

    pub fn hash_into(&self, h: &mut Fnv) {
        h.write_u64(self.location.code());
        h.write_u64(self.problems.len() as u64);
        for problem in &self.problems {
            h.write_u64(problem.code());
        }
        h.write_u64(self.asynchrony.len() as u64);
        for kind in &self.asynchrony {
            h.write_u64(kind.code());
        }
    }
}

/// 症例のもとにした文献・資料(コアは使わない)
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Reference {
    pub title: String,
    pub url: String,
}

/// 終了した後に画面が見せる解説。所見の正解(`findings`)だけをコアが使う
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Debrief {
    pub diagnosis: String,
    pub explanation: String,
    /// 試験でどう問われるか(1 段落)
    pub exam_note: String,
    #[serde(default)]
    pub references: Vec<Reference>,
    /// 解説の図の指定(画面だけが使う。中身は読まない)
    #[serde(default)]
    pub figures: Option<IgnoredAny>,
    /// 所見の正解。症例(`kind: case`)では必ず書く。基礎の課題(`kind: drill`)には書かない
    #[serde(default)]
    pub findings: Option<Findings>,
}

/// 出来事の種類に当たる、問 1 の場所と問 2 の答え(患者の状態の変化は無い)
pub fn expected_of(change: &Change) -> Option<(Location, Problem)> {
    let pair = match change {
        Change::Bronchospasm { .. } => (Location::Airway, Problem::Bronchospasm),
        Change::Secretions { .. } => (Location::Airway, Problem::Secretions),
        Change::MainstemIntubation { .. } => (Location::TubeCircuit, Problem::MainstemIntubation),
        Change::TensionPneumothorax { .. } => (Location::Pleura, Problem::TensionPneumothorax),
        Change::CuffLeak { .. } => (Location::TubeCircuit, Problem::CuffLeak),
        Change::CircuitLeak { .. } | Change::Disconnection {} => {
            (Location::TubeCircuit, Problem::CircuitLeak)
        }
        Change::CircuitWater { .. } => (Location::TubeCircuit, Problem::CircuitWater),
        Change::HmeClog { .. } | Change::FilterClog { .. } => {
            (Location::TubeCircuit, Problem::HmeFilterClog)
        }
        Change::MaskLeak { .. } => (Location::TubeCircuit, Problem::MaskLeak),
        Change::Misconnection { .. } => (Location::TubeCircuit, Problem::Misconnection),
        Change::PowerFailure { .. } => (Location::Supply, Problem::PowerFailure),
        Change::GasSupplyLoss {} => (Location::Supply, Problem::GasSupplyFailure),
        Change::PatientChange { .. } => return None,
    };
    Some(pair)
}

/// 解説と所見の検査。症例は所見が要り、出来事と食い違わないこと。基礎の課題は所見を書かない
pub fn check(scenario: &Scenario) -> Result<(), SimError> {
    let debrief = &scenario.debrief;
    if debrief.diagnosis.is_empty()
        || debrief.explanation.is_empty()
        || debrief.exam_note.is_empty()
    {
        return fail("debrief の diagnosis・explanation・exam_note が空です".to_string());
    }
    for reference in &debrief.references {
        if reference.title.is_empty() || !reference.url.starts_with("https://") {
            return fail(
                "debrief.references[] は title と https:// で始まる url を書いてください"
                    .to_string(),
            );
        }
    }
    let findings = match (scenario.kind, &debrief.findings) {
        (Kind::Drill, None) => return Ok(()),
        (Kind::Drill, Some(_)) => {
            return fail("基礎の課題(kind が drill)には debrief.findings を書きません".to_string());
        }
        (Kind::Case, None) => {
            return fail("症例(kind が case)には debrief.findings が要ります".to_string());
        }
        (Kind::Case, Some(findings)) => findings,
    };
    findings
        .check_shape()
        .map_err(|message| SimError::Scenario(format!("debrief.findings: {message}")))?;

    // 出来事 → 問 2 にあること。問 1 は、出来事の場所のどれか
    let expected: Vec<(Location, Problem)> = scenario
        .events
        .iter()
        .filter_map(|event| expected_of(&event.change))
        .collect();
    for &(_, problem) in &expected {
        if !findings.problems.contains(&problem) {
            return fail(format!(
                "debrief.findings.problems に、出来事に当たる {} がありません",
                problem_id(problem)
            ));
        }
    }
    if !expected.is_empty()
        && !expected
            .iter()
            .any(|&(location, _)| location == findings.location)
    {
        return fail(
            "debrief.findings.location が、出来事の場所(例: 緊張性気胸は pleura)と合いません"
                .to_string(),
        );
    }
    // 出来事でしか起きない答え(と、症例に書いた始めからのリーク)が、症例に無いのに正解にある
    let has = |problem: Problem| expected.iter().any(|&(_, p)| p == problem);
    for &problem in &findings.problems {
        let backed = match problem {
            Problem::TensionPneumothorax
            | Problem::MainstemIntubation
            | Problem::CircuitWater
            | Problem::HmeFilterClog
            | Problem::Misconnection
            | Problem::PowerFailure
            | Problem::GasSupplyFailure => has(problem),
            Problem::CuffLeak => {
                has(problem)
                    || scenario
                        .tube
                        .as_ref()
                        .is_some_and(|tube| tube.cuff_leak.is_some())
            }
            Problem::CircuitLeak => has(problem) || scenario.circuit.leak.is_some(),
            Problem::MaskLeak => {
                has(problem)
                    || scenario
                        .mask
                        .as_ref()
                        .is_some_and(|mask| mask.leak.is_some())
            }
            _ => true,
        };
        if !backed {
            return fail(format!(
                "debrief.findings.problems の {} に当たる出来事(か症例のリーク)がありません",
                problem_id(problem)
            ));
        }
    }
    Ok(())
}

/// 問 2 の id(エラーの文言用)
fn problem_id(problem: Problem) -> String {
    serde_json::to_value(problem)
        .ok()
        .and_then(|value| value.as_str().map(str::to_string))
        .unwrap_or_default()
}

/// 所見の回答の記録
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct FindingsAnswer {
    /// 答えた刻み
    pub tick: u64,
    #[serde(flatten)]
    pub findings: Findings,
}

/// 所見の指標。正解と正誤は、終えた後だけ入る
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct FindingsMetrics {
    pub answer: Option<FindingsAnswer>,
    pub correct_findings: Option<Findings>,
    /// 問ごとの正誤(終えた後・答えていれば)
    pub location_correct: Option<bool>,
    pub problems_correct: Option<bool>,
    pub asynchrony_correct: Option<bool>,
}

impl FindingsMetrics {
    /// 回答と正解から作る。`finished` でなければ正解と正誤を入れない
    pub fn new(answer: Option<&FindingsAnswer>, truth: &Findings, finished: bool) -> Self {
        let judge = |pick: fn(&Findings, &Findings) -> bool| {
            answer
                .filter(|_| finished)
                .map(|answer| pick(&answer.findings, truth))
        };
        FindingsMetrics {
            answer: answer.cloned(),
            correct_findings: finished.then(|| truth.clone()),
            location_correct: judge(|a, t| a.location == t.location),
            problems_correct: judge(|a, t| {
                let probe = Findings {
                    location: t.location,
                    problems: a.problems.clone(),
                    asynchrony: t.asynchrony.clone(),
                };
                probe.matches(t)
            }),
            asynchrony_correct: judge(|a, t| {
                let probe = Findings {
                    location: t.location,
                    problems: t.problems.clone(),
                    asynchrony: a.asynchrony.clone(),
                };
                probe.matches(t)
            }),
        }
    }
}
