//! WebAssembly の口。1 コマに 1 回の粗い呼び出しで使う。受け渡しは数値の配列(コピー)だけ。

use wasm_bindgen::prelude::*;

use crate::motion::{HeartFrame, HeartMotion};

/// エンジンの版
#[wasm_bindgen]
pub fn engine_version() -> String {
    crate::ENGINE_VERSION.to_string()
}

/// 拍動の変位。心臓の影の頂点と、冠動脈の点の両方に使う
#[wasm_bindgen]
pub struct HeartBeat {
    inner: HeartMotion,
}

#[wasm_bindgen]
impl HeartBeat {
    /// `frame` は [心尖 xyz, 房室弁輪の中心 xyz, 左室の自由壁の向き xyz, 心房の天井の高さ] の 10 個
    #[wasm_bindgen(constructor)]
    pub fn new(frame: &[f64], heart_rate_bpm: u32) -> Result<HeartBeat, JsError> {
        if frame.len() != 10 {
            return Err(JsError::new("frame は 10 個の数にしてください"));
        }
        let inner = HeartMotion::new(
            HeartFrame {
                apex: [frame[0], frame[1], frame[2]],
                base: [frame[3], frame[4], frame[5]],
                left: [frame[6], frame[7], frame[8]],
                roof: frame[9],
            },
            heart_rate_bpm,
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

    /// 時刻 `t_ms` の時相 [心室の収縮, 心房の収縮, 大動脈の脈](どれも 0〜1)
    pub fn phases(&self, t_ms: f64) -> Vec<f32> {
        let phases = self.inner.phases(t_ms);
        vec![
            phases.ventricle as f32,
            phases.atrium as f32,
            phases.arterial as f32,
        ]
    }

    /// 1 拍の長さ(ms)
    pub fn cycle_ms(&self) -> f64 {
        self.inner.cycle().length_ms
    }
}
