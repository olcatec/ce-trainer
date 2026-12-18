//! WebAssembly の口。1 コマに 1 回の粗い呼び出しで使う。受け渡しは数値の配列(コピー)だけ。

use wasm_bindgen::prelude::*;

use crate::anatomy::veins::{Vein, coronary_veins};
use crate::anatomy::wall;
use crate::anatomy::{CoronaryTree, HeartPose, TreeSpec};
use crate::aorta::{Aorta, AortaSpec};
use crate::case::{Lesion, Wall};
use crate::catheter::{CatheterPath, CatheterSpec, build};
use crate::geom::Vec3;
use crate::motion::wall::{COLS, ROWS};
use crate::motion::{Cycle, HeartFrame, HeartMotion, Rhythm, WallMap};
use crate::reflux::RefluxSpec;
use crate::segment::Vessel;

/// エンジンの版
#[wasm_bindgen]
pub fn engine_version() -> String {
    crate::ENGINE_VERSION.to_string()
}

fn rhythm(json: &str) -> Result<Rhythm, JsError> {
    serde_json::from_str(json).map_err(|e| JsError::new(&e.to_string()))
}

/// 拍動と呼吸の変位。心臓の影の頂点と、冠動脈の点の両方に使う
#[wasm_bindgen]
pub struct HeartBeat {
    inner: HeartMotion,
}

#[wasm_bindgen]
impl HeartBeat {
    /// `frame` は [心尖 xyz, 房室弁輪の中心 xyz, 左室の自由壁の向き xyz, 心房の天井の高さ] の 10 個。
    /// `rhythm_json` は心拍・RR のゆらぎ・呼吸(Rhythm。省いた項目は既定)
    #[wasm_bindgen(constructor)]
    pub fn new(frame: &[f64], rhythm_json: &str) -> Result<HeartBeat, JsError> {
        if frame.len() != 10 {
            return Err(JsError::new("frame は 10 個の数にしてください"));
        }
        let inner = HeartMotion::with_rhythm(
            HeartFrame {
                apex: [frame[0], frame[1], frame[2]],
                base: [frame[3], frame[4], frame[5]],
                left: [frame[6], frame[7], frame[8]],
                roof: frame[9],
            },
            &rhythm(rhythm_json)?,
        );
        Ok(HeartBeat { inner })
    }

    /// 拡張末期の点(`stride` 個ごとに先頭の 3 つが xyz)を、時刻 `t_ms` の位置にして `out` に書く。
    /// xyz の後ろの値は、そのまま写す
    pub fn displace(&self, base: &[f32], stride: usize, t_ms: f64, out: &mut [f32]) {
        if stride < 3 || base.len() != out.len() {
            return;
        }
        let phases = self.inner.phases(t_ms);
        for (from, to) in base.chunks_exact(stride).zip(out.chunks_exact_mut(stride)) {
            let moved = self.inner.displace_with(
                [f64::from(from[0]), f64::from(from[1]), f64::from(from[2])],
                phases,
            );
            to[0] = moved[0] as f32;
            to[1] = moved[1] as f32;
            to[2] = moved[2] as f32;
            to[3..].copy_from_slice(&from[3..]);
        }
    }

    /// 時刻 `t_ms` の時相 [心室の収縮, 心房の収縮, 大動脈の脈, 心房の大きさ(どれも 0〜1), 横隔膜の下がり mm]
    pub fn phases(&self, t_ms: f64) -> Vec<f32> {
        let phases = self.inner.phases(t_ms);
        vec![
            phases.ventricle as f32,
            phases.atrium as f32,
            phases.arterial as f32,
            phases.atrial_size as f32,
            phases.breath_mm as f32,
        ]
    }

    /// 左室の壁運動を当てる。`data` は `CoronaryShape.wall` の返す値(先頭の [段の数 h, 段の数 ψ] と倍率の格子)。
    /// 形が合わなければ何もしない(どこも正常のまま)
    pub fn set_wall(&mut self, data: &[f64]) {
        if data.len() < 2 + ROWS * COLS || data[0] as usize != ROWS || data[1] as usize != COLS {
            return;
        }
        if let Some(map) = WallMap::from_factors(data[2..2 + ROWS * COLS].to_vec()) {
            self.inner.set_wall(map);
        }
    }

    /// 平均の 1 拍の長さ(ms)
    pub fn cycle_ms(&self) -> f64 {
        self.inner.cycle().length_ms
    }
}

fn vessel(right: bool) -> Vessel {
    if right { Vessel::Rca } else { Vessel::Lca }
}

/// 届かない時間を、描く側の約束の 1e9 にする
fn finite_or_never(ms: f64) -> f32 {
    if ms.is_finite() { ms as f32 } else { 1e9 }
}

fn flat(points: &[Vec3]) -> Vec<f32> {
    points
        .iter()
        .flat_map(|p| [p[0] as f32, p[1] as f32, p[2] as f32])
        .collect()
}

/// 大動脈の基部(入口部・カスプ)と、そこへかかるカテーテルの道筋
/// 心臓の姿勢(HeartPose の JSON)を当てた大動脈の指定(AortaSpec の JSON)を返す。
/// 冠動脈の木・心臓の影・縦隔は、この大動脈から作る
#[wasm_bindgen]
pub fn pose_aorta(spec_json: &str, pose_json: &str) -> Result<String, JsError> {
    let spec: AortaSpec =
        serde_json::from_str(spec_json).map_err(|e| JsError::new(&e.to_string()))?;
    let pose: HeartPose =
        serde_json::from_str(pose_json).map_err(|e| JsError::new(&e.to_string()))?;
    let posed =
        crate::anatomy::pose_aorta(&spec, &pose).map_err(|e| JsError::new(&e.to_string()))?;
    serde_json::to_string(&posed).map_err(|e| JsError::new(&e.to_string()))
}

#[wasm_bindgen]
pub struct AortaRoot {
    inner: Aorta,
}

#[wasm_bindgen]
impl AortaRoot {
    /// `spec_json` は大動脈の形の指定(AortaSpec)
    #[wasm_bindgen(constructor)]
    pub fn new(spec_json: &str) -> Result<AortaRoot, JsError> {
        let spec: AortaSpec =
            serde_json::from_str(spec_json).map_err(|e| JsError::new(&e.to_string()))?;
        let inner = Aorta::new(spec).map_err(|e| JsError::new(&e.to_string()))?;
        Ok(AortaRoot { inner })
    }

    /// 入口部 [位置 xyz, 外へ向かう向き xyz, 弁輪からの高さ]
    pub fn ostium(&self, right: bool) -> Vec<f64> {
        let ostium = self.inner.ostium(vessel(right));
        let mut out = ostium.position.to_vec();
        out.extend(ostium.outward);
        out.push(ostium.along);
        out
    }

    /// その入口部のある洞の、造影剤が溜まる所 [中心 xyz, 軸 3 本の xyz, 半径 3 つ](15 個)
    pub fn sinus_pool(&self, right: bool) -> Vec<f64> {
        let pool = self.inner.sinus_pool(vessel(right));
        let mut out = pool.center.to_vec();
        for axis in pool.axes {
            out.extend(axis);
        }
        out.extend(pool.radii);
        out
    }

    /// あふれた造影剤が上行大動脈へ流れていく道筋(入口部から上へ。xyz の並び)
    pub fn plume_line(&self, right: bool, length_mm: f64) -> Vec<f32> {
        flat(&self.inner.plume_line(vessel(right), length_mm))
    }

    /// 冠動脈の木を作る(入口部はこの大動脈のもの)。`spec_json` は木の指定(TreeSpec)
    pub fn tree(&self, spec_json: &str) -> Result<CoronaryShape, JsError> {
        let spec: TreeSpec =
            serde_json::from_str(spec_json).map_err(|e| JsError::new(&e.to_string()))?;
        let ostia = [
            self.inner.ostium(Vessel::Lca).position,
            self.inner.ostium(Vessel::Rca).position,
        ];
        let inner = CoronaryTree::build(&spec, ostia);
        let veins = coronary_veins(&inner);
        Ok(CoronaryShape {
            inner,
            veins,
            lesions: spec.lesions,
        })
    }

    /// カテーテルの道筋を作る。`spec_json` はカテーテルの指定(CatheterSpec)
    pub fn catheter(&self, spec_json: &str) -> Result<CatheterShape, JsError> {
        let spec: CatheterSpec =
            serde_json::from_str(spec_json).map_err(|e| JsError::new(&e.to_string()))?;
        let inner = build(&self.inner, &spec).map_err(|e| JsError::new(&e.to_string()))?;
        Ok(CatheterShape { inner })
    }
}

/// かかった状態のカテーテルの形
#[wasm_bindgen]
pub struct CatheterShape {
    inner: CatheterPath,
}

#[wasm_bindgen]
impl CatheterShape {
    /// 道筋の点(手元の側 → 先。1 mm ごと。xyz の並び)
    pub fn points(&self) -> Vec<f32> {
        flat(&self.inner.points)
    }

    /// 外径の半分(mm)
    pub fn radius_mm(&self) -> f64 {
        self.inner.radius_mm
    }

    /// 右冠動脈にかかっているか
    pub fn right(&self) -> bool {
        self.inner.vessel == Vessel::Rca
    }

    /// 対側の壁にもたれる点 xyz(無ければ空)
    pub fn contact(&self) -> Vec<f64> {
        self.inner.contact.map(|p| p.to_vec()).unwrap_or_default()
    }

    /// 腕と対側の壁の角度(度。無ければ NaN)
    pub fn contact_angle_deg(&self) -> f64 {
        self.inner.contact_angle_deg.unwrap_or(f64::NAN)
    }

    /// 先の向き xyz
    pub fn tip_direction(&self) -> Vec<f64> {
        self.inner.tip_direction.to_vec()
    }
}

/// 造影剤の注入と、カスプへの逆流
#[wasm_bindgen]
pub struct Injection {
    spec: RefluxSpec,
    cycle: Cycle,
}

#[wasm_bindgen]
impl Injection {
    /// `spec_json` は注入と逆流の指定(RefluxSpec)、`rhythm_json` は心拍・RR のゆらぎ・呼吸(HeartBeat と同じもの)
    #[wasm_bindgen(constructor)]
    pub fn new(spec_json: &str, rhythm_json: &str) -> Result<Injection, JsError> {
        let spec: RefluxSpec =
            serde_json::from_str(spec_json).map_err(|e| JsError::new(&e.to_string()))?;
        Ok(Injection {
            spec,
            cycle: Cycle::with_rhythm(&rhythm(rhythm_json)?),
        })
    }

    /// 冠動脈に入る血液の濃さ(0〜1)を、時刻 0 から `step_ms` ごとに `count` 個。
    /// 血管の中の造影剤の流れ(入口の濃さを、流れの遅れだけずらして使う)のため
    pub fn inlet_curve(&self, step_ms: f64, count: usize) -> Vec<f32> {
        (0..count)
            .map(|i| self.spec.inlet(&self.cycle, step_ms * i as f64) as f32)
            .collect()
    }

    /// 冠動脈の流れで進む時間(ms)を、時刻 0 から `step_ms` ごとに `count` 個(増え続ける)。
    /// 点に届くまでの時間(CoronaryShape の点の 5 番目)は、この時間で数える
    pub fn flow_time_curve(&self, step_ms: f64, count: usize) -> Vec<f32> {
        let mut out = Vec::with_capacity(count);
        let mut total = 0.0;
        let mut previous = 0.0;
        for i in 0..count {
            let t = step_ms * i as f64;
            // 区間ごとに足す(毎回はじめから積分しない)
            total +=
                self.spec.flow_time(&self.cycle, t) - self.spec.flow_time(&self.cycle, previous);
            previous = t;
            out.push(total as f32);
        }
        out
    }

    /// 時刻 `t_ms` の状態 [カテーテルの内腔, 冠動脈に入る濃さ, 洞の濃さ, 上行大動脈へ流れる濃さ, 逆流 µL/秒,
    /// 駆出の進み 0〜1, 駆出が終わってからの ms, 駆出の時間の合計 ms, 直近の駆出の始まりの洞の濃さ]
    pub fn state(&self, t_ms: f64) -> Vec<f32> {
        let state = self.spec.at(&self.cycle, t_ms);
        vec![
            state.catheter as f32,
            state.inlet as f32,
            state.pool as f32,
            state.plume as f32,
            state.reflux_ul_s as f32,
            state.ejection as f32,
            state.since_ejection_ms as f32,
            state.transport_ms as f32,
            state.pool_before_ejection as f32,
        ]
    }
}

/// 冠動脈の木(描く側へ数値の配列で渡す)
#[wasm_bindgen]
pub struct CoronaryShape {
    inner: CoronaryTree,
    veins: Vec<Vein>,
    lesions: Vec<Lesion>,
}

#[wasm_bindgen]
impl CoronaryShape {
    fn branch_offsets(&self) -> Vec<usize> {
        let mut first = Vec::with_capacity(self.inner.branches.len());
        let mut total = 0;
        for branch in &self.inner.branches {
            first.push(total);
            total += branch.points.len();
        }
        first
    }

    /// 枝の起始が接続する親枝上の点の番号(points の通し番号。大動脈から直接出る枝は -1)。
    pub fn branch_origins(&self) -> Vec<i32> {
        let first = self.branch_offsets();
        self.inner
            .branches
            .iter()
            .map(|branch| branch.parent.map_or(-1, |(b, i)| (first[b] + i) as i32))
            .collect()
    }

    /// 点ごとに [x, y, z, 半径(mm), 造影剤が届くまでの時間(ms。流れで進む時間。届かなければ 1e9)]。枝の順に並ぶ
    pub fn points(&self) -> Vec<f32> {
        self.inner
            .branches
            .iter()
            .flat_map(|b| b.points.iter())
            .flat_map(|p| {
                [
                    p.position[0] as f32,
                    p.position[1] as f32,
                    p.position[2] as f32,
                    p.radius_mm as f32,
                    finite_or_never(p.arrival_ms),
                ]
            })
            .collect()
    }

    /// 点ごとの、届く造影剤の濃さ(0〜1。病変の先の遅い流れでは薄い)
    pub fn densities(&self) -> Vec<f32> {
        self.inner
            .branches
            .iter()
            .flat_map(|b| b.points.iter().map(|p| p.density as f32))
            .collect()
    }

    /// 点ごとに [反対側の冠動脈の造影で、側副血行路から届くまでの時間(ms。届かなければ 1e9), その濃さ]
    pub fn cross(&self) -> Vec<f32> {
        self.inner
            .branches
            .iter()
            .flat_map(|b| b.points.iter())
            .flat_map(|p| [finite_or_never(p.cross_arrival_ms), p.cross_density as f32])
            .collect()
    }

    /// 病変のまわりの形の点ごとに [x, y, z, 半径(mm), 造影剤が届くまでの時間(ms。届かなければ 1e9)]。形の順に並ぶ
    pub fn feature_points(&self) -> Vec<f32> {
        self.inner
            .features
            .iter()
            .flat_map(|f| f.points.iter())
            .flat_map(|p| {
                [
                    p.position[0] as f32,
                    p.position[1] as f32,
                    p.position[2] as f32,
                    p.radius_mm as f32,
                    finite_or_never(p.arrival_ms),
                ]
            })
            .collect()
    }

    /// 病変のまわりの形の点ごとの濃さ(石灰化では骨に対する濃さ・欠損では引く割合)
    pub fn feature_densities(&self) -> Vec<f32> {
        self.inner
            .features
            .iter()
            .flat_map(|f| f.points.iter().map(|p| p.density as f32))
            .collect()
    }

    /// 病変のまわりの形の点ごとの、濃さを借りる木の点の番号(points の並びの番号。無ければ -1)
    pub fn feature_anchors(&self) -> Vec<i32> {
        let first = self.branch_offsets();
        self.inner
            .features
            .iter()
            .flat_map(|f| f.points.iter())
            .map(|p| p.anchor.map_or(-1, |(b, i)| (first[b] + i) as i32))
            .collect()
    }

    /// 病変のまわりの形ごとに [最初の点の番号, 点の数, 種類(0: 石灰化・1: 内腔・2: 欠損・3: 染まり・4: 止まった内腔),
    /// どちらの造影で写るか(0: 左・1: 右), 流れ去る時定数(ms)]
    pub fn features(&self) -> Vec<u32> {
        let mut first = 0u32;
        let mut out = vec![];
        for feature in &self.inner.features {
            let count = feature.points.len() as u32;
            out.extend([
                first,
                count,
                feature.kind.code(),
                u32::from(feature.vessel == Vessel::Rca),
                feature.washout_ms.round() as u32,
            ]);
            first += count;
        }
        out
    }

    /// 枝ごとに [最初の点の番号, 点の数]
    pub fn branches(&self) -> Vec<u32> {
        let mut first = 0u32;
        let mut out = vec![];
        for branch in &self.inner.branches {
            let count = branch.points.len() as u32;
            out.extend([first, count]);
            first += count;
        }
        out
    }

    /// 枝の名前(論文の記号。LM・LAD・LCx・RCA・S1・D1 など)をカンマでつないだもの
    pub fn names(&self) -> String {
        let names: Vec<&str> = self.inner.branches.iter().map(|b| b.name).collect();
        names.join(",")
    }

    /// 冠動脈(左・右)ごとの、注入を受け入れられる割合(病変が無ければ 1。強い狭窄・閉塞が近位にあるほど小さい)。
    /// 受け入れられない分は、入口部からカスプへあふれる
    pub fn acceptance(&self) -> Vec<f32> {
        self.inner.acceptance.iter().map(|&a| a as f32).collect()
    }

    /// 点ごとの冠動脈(0: 左・1: 右)
    pub fn sides(&self) -> Vec<u8> {
        self.inner
            .branches
            .iter()
            .flat_map(|b| {
                b.points
                    .iter()
                    .map(move |_| u8::from(b.vessel == Vessel::Rca))
            })
            .collect()
    }

    /// 点ごとの AHA の区域(Segment::code。番号の無い枝は 0)
    pub fn segments(&self) -> Vec<u8> {
        self.inner
            .branches
            .iter()
            .flat_map(|b| b.points.iter())
            .map(|p| p.segment.map_or(0, |s| s.code() as u8))
            .collect()
    }

    /// 冠静脈の点ごとに [x, y, z, 半径(mm), 静脈の始まりから届くまでの時間(ms)]。静脈の順に並ぶ
    pub fn vein_points(&self) -> Vec<f32> {
        self.veins
            .iter()
            .flat_map(|v| v.points.iter())
            .flat_map(|p| {
                [
                    p.position[0] as f32,
                    p.position[1] as f32,
                    p.position[2] as f32,
                    p.radius_mm as f32,
                    p.delay_ms as f32,
                ]
            })
            .collect()
    }

    /// 冠静脈の点ごとの濃さ(静脈の入口の濃さに掛ける)
    pub fn vein_densities(&self) -> Vec<f32> {
        self.veins
            .iter()
            .flat_map(|v| v.points.iter().map(|p| p.density as f32))
            .collect()
    }

    /// 冠静脈ごとに [最初の点の番号, 点の数, どちらの造影で染まるか(1: 左・2: 右・3: 両方)]
    pub fn veins(&self) -> Vec<u32> {
        let mut first = 0u32;
        let mut out = vec![];
        for vein in &self.veins {
            let count = vein.points.len() as u32;
            out.extend([
                first,
                count,
                u32::from(vein.drains[0]) | (u32::from(vein.drains[1]) << 1),
            ]);
            first += count;
        }
        out
    }

    /// 左室の壁運動の倍率 [段の数 h, 段の数 ψ, 倍率の格子(h の段ごとに ψ), AHA 17 区域ごとの倍率の平均 17 個]。
    /// `wall_json` は症例の wall(梗塞と区域ごとの上書き。空なら木の血流からだけ)
    pub fn wall(&self, wall_json: &str) -> Result<Vec<f64>, JsError> {
        let spec: Wall =
            serde_json::from_str(wall_json).map_err(|e| JsError::new(&e.to_string()))?;
        let made = wall::build(&self.inner, &spec, &self.lesions);
        let mut out = vec![ROWS as f64, COLS as f64];
        out.extend_from_slice(made.map.factors());
        out.extend(made.segments);
        Ok(out)
    }

    /// 木に合わせた心臓 [心尖 xyz, 房室弁輪の中心 xyz, 左室の自由壁の向き xyz, 心房の天井の高さ, 房室間溝の半径 mm]
    pub fn heart(&self) -> Vec<f64> {
        let fit = self.inner.heart;
        let mut out = fit.frame.apex.to_vec();
        out.extend(fit.frame.base);
        out.extend(fit.frame.left);
        out.extend([fit.frame.roof, fit.girth_mm]);
        out
    }
}
