//! WebAssembly の口。1 フレームに 1 回の粗い呼び出しで使う。
//! 受け渡しは JSON の文字列と、コピーした数値の配列だけ(メモリを直接見せない)。

use wasm_bindgen::prelude::*;

use crate::engine::{ENGINE_VERSION, Sim};
use crate::error::SimError;
use crate::replay::{ReplayCore, parse_seed, run_replay};
use crate::wave::{CHANNELS, SAMPLE_INTERVAL_MS};

fn js_error(error: SimError) -> JsError {
    JsError::new(&error.to_string())
}

fn to_json<T: serde::Serialize>(value: &T) -> Result<String, JsError> {
    serde_json::to_string(value).map_err(|e| JsError::new(&e.to_string()))
}

#[wasm_bindgen]
pub struct VentilatorSim {
    inner: Sim,
}

#[wasm_bindgen]
impl VentilatorSim {
    /// `seed` は 64 ビットの整数を 10 進の文字列で渡す。
    /// 中で準備の時間(最初の設定のまま 60 秒ぶん)を進めてから、刻み 0 にする
    #[wasm_bindgen(constructor)]
    pub fn new(scenario_json: &str, seed: &str) -> Result<VentilatorSim, JsError> {
        let seed = parse_seed(seed).map_err(js_error)?;
        Ok(VentilatorSim {
            inner: Sim::new(scenario_json, seed).map_err(js_error)?,
        })
    }

    /// 操作(JSON)を受け取る
    pub fn apply(&mut self, command_json: &str) -> Result<(), JsError> {
        self.inner.apply_json(command_json).map_err(js_error)
    }

    /// `ticks` 刻み進め、その間の出来事を JSON の配列で返す。数値の異常で止まったときはエラー
    pub fn step(&mut self, ticks: u32) -> Result<String, JsError> {
        to_json(&self.inner.step(ticks).map_err(js_error)?)
    }

    /// 表示用の波形(`sample_interval_ms()` ごとに 1 点。1 点につき `channels()` 個の値)
    pub fn take_samples(&mut self) -> Vec<f32> {
        self.inner.take_samples()
    }

    /// バーチャル人工呼吸器で次の step から肺容積の観察を始める。
    pub fn start_lung_trace(&mut self) {
        self.inner.start_lung_trace();
    }

    /// 波形と同期した肺容積（mL、弛緩位からの変化）を取り出し、観察を終える。
    pub fn take_lung_trace_ml(&mut self) -> Vec<f32> {
        self.inner.take_lung_trace_ml()
    }

    pub fn tick(&self) -> f64 {
        self.inner.tick() as f64
    }

    /// 画面に出す状態(JSON)
    pub fn view(&self) -> Result<String, JsError> {
        to_json(&self.inner.view())
    }

    /// 生の指標(JSON)
    pub fn metrics(&self) -> Result<String, JsError> {
        to_json(&self.inner.metrics())
    }

    /// ここまでのリプレイ(JSON)
    pub fn replay(&self) -> Result<String, JsError> {
        to_json(&self.inner.replay())
    }

    pub fn state_hash(&self) -> String {
        self.inner.state_hash()
    }

    /// 胸部の状態(JSON)。終えた後だけ(プレイ中はエラー)
    pub fn chest_view(&self) -> Result<String, JsError> {
        to_json(&self.inner.chest_view().map_err(js_error)?)
    }

    /// レントゲンの記録の中身(JSON)。`index` は `view().chest_xrays[].index`。プレイ中も読める
    pub fn chest_record(&self, index: u32) -> Result<String, JsError> {
        to_json(&self.inner.chest_record(index as usize).map_err(js_error)?)
    }

    /// 解説用の口(JSON): 起きた出来事・報告の正誤・胸部の状態。終えた後だけ(プレイ中はエラー)
    pub fn debrief(&self) -> Result<String, JsError> {
        to_json(&self.inner.debrief().map_err(js_error)?)
    }
}

/// コアの版
#[wasm_bindgen]
pub fn engine_version() -> String {
    ENGINE_VERSION.to_string()
}

/// 波形の 1 点あたりの値の数
#[wasm_bindgen]
pub fn channels() -> u32 {
    CHANNELS as u32
}

/// 波形の点の間隔(ms)
#[wasm_bindgen]
pub fn sample_interval_ms() -> u32 {
    SAMPLE_INTERVAL_MS as u32
}

/// 設定とアラームの上下限の決まり(JSON): モードごとの項目と並び・範囲・刻み・単位(`machine::spec`)
#[wasm_bindgen]
pub fn settings_spec() -> Result<String, JsError> {
    to_json(&crate::machine::spec::settings_spec())
}

/// リプレイ(JSON)を計算し直し、結果(JSON)を返す
#[wasm_bindgen]
pub fn replay_run(scenario_json: &str, replay_json: &str) -> Result<String, JsError> {
    let replay: ReplayCore =
        serde_json::from_str(replay_json).map_err(|e| JsError::new(&e.to_string()))?;
    to_json(&run_replay(scenario_json, &replay).map_err(js_error)?)
}
