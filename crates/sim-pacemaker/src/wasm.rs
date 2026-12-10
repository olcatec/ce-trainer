//! WebAssembly の口。1 フレームに 1 回の粗い呼び出しで使う。
//! 受け渡しは JSON の文字列と、コピーした数値の配列だけ(メモリを直接見せない)。

use wasm_bindgen::prelude::*;

use crate::engine::{ENGINE_VERSION, Sim};
use crate::error::SimError;
use crate::replay::{ReplayCore, parse_seed, run_replay};
use crate::wave::CHANNELS;

fn js_error(error: SimError) -> JsError {
    JsError::new(&error.to_string())
}

fn to_json<T: serde::Serialize>(value: &T) -> Result<String, JsError> {
    serde_json::to_string(value).map_err(|e| JsError::new(&e.to_string()))
}

#[wasm_bindgen]
pub struct PacemakerSim {
    inner: Sim,
}

#[wasm_bindgen]
impl PacemakerSim {
    /// `seed` は 64 ビットの整数を 10 進の文字列で渡す
    #[wasm_bindgen(constructor)]
    pub fn new(scenario_json: &str, seed: &str) -> Result<PacemakerSim, JsError> {
        let seed = parse_seed(seed).map_err(js_error)?;
        Ok(PacemakerSim {
            inner: Sim::new(scenario_json, seed).map_err(js_error)?,
        })
    }

    /// 操作(JSON)を受け取る
    pub fn apply(&mut self, command_json: &str) -> Result<(), JsError> {
        self.inner.apply_json(command_json).map_err(js_error)
    }

    /// `ticks` 刻み進め、その間の出来事を JSON の配列で返す
    pub fn step(&mut self, ticks: u32) -> Result<String, JsError> {
        to_json(&self.inner.step(ticks))
    }

    /// 表示用の波形(1 刻みにつき `channels()` 個の値。単位 mV)
    pub fn take_samples(&mut self) -> Vec<f32> {
        self.inner.take_samples()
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
}

/// コアの版
#[wasm_bindgen]
pub fn engine_version() -> String {
    ENGINE_VERSION.to_string()
}

/// 波形の 1 刻みあたりの値の数
#[wasm_bindgen]
pub fn channels() -> u32 {
    CHANNELS as u32
}

/// リプレイ(JSON)を計算し直し、結果(JSON)を返す
#[wasm_bindgen]
pub fn replay_run(scenario_json: &str, replay_json: &str) -> Result<String, JsError> {
    let replay: ReplayCore =
        serde_json::from_str(replay_json).map_err(|e| JsError::new(&e.to_string()))?;
    to_json(&run_replay(scenario_json, &replay).map_err(js_error)?)
}
