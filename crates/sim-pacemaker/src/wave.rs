//! 表示用の波形。出来事ごとの型を重ね合わせる。**採点にも状態のハッシュにも使わない。**
//! 1 刻みにつき 3 つの値(体表心電図・心房の心内心電図・心室の心内心電図、単位 mV)を出す。

use std::f32::consts::PI;

/// 1 刻みあたりのチャンネルの数
pub const CHANNELS: usize = 3;

/// いちばん長い型の長さ(これより古い型は捨てる)
const MAX_SHAPE_MS: u64 = 500;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Shape {
    /// 心房の興奮(P 波と心房の心内心電図。波高 mV。リードが無ければ 0)
    Atrial { egm_mv: f32 },
    /// 伝導による幅の狭い QRS
    Conducted { egm_mv: f32 },
    /// 補充調律の幅の広い QRS
    Escape { egm_mv: f32 },
    /// 心室期外収縮の幅の広い大きな QRS と、逆向きの T 波
    Premature { egm_mv: f32 },
    /// 心房細動の f 波(小さく不規則)
    Fibrillatory { egm_mv: f32 },
    /// 逆行性の P 波(体表では陰性)
    Retrograde { egm_mv: f32 },
    /// リードが拾う心臓の興奮でない信号(T 波・遠隔 R 波)。`atrial` なら心房の心内心電図に出す
    Signal { atrial: bool, egm_mv: f32 },
    /// 心房の刺激のスパイクだけ(捕捉なし)
    AtrialSpike,
    /// 心房の刺激と捕捉(P 波が続く)
    AtrialPaced,
    /// 刺激のスパイクだけ(捕捉なし・偽フュージョン)
    Spike,
    /// 刺激と捕捉
    Paced,
    /// 刺激とフュージョン
    Fusion,
}

#[derive(Clone, Debug, Default)]
pub struct WaveSynth {
    active: Vec<(u64, Shape)>,
    samples: Vec<f32>,
}

fn half_sine(dt: f32, start: f32, duration: f32, amplitude: f32) -> f32 {
    let x = dt - start;
    if x < 0.0 || x >= duration {
        0.0
    } else {
        amplitude * (PI * x / duration).sin()
    }
}

fn spike(dt: f32, amplitude: f32) -> f32 {
    if dt < 2.0 { amplitude } else { 0.0 }
}

fn narrow_qrs(dt: f32) -> f32 {
    half_sine(dt, 0.0, 16.0, -0.08)
        + half_sine(dt, 16.0, 44.0, 1.0)
        + half_sine(dt, 60.0, 30.0, -0.2)
        + half_sine(dt, 190.0, 170.0, 0.25)
}

fn wide_qrs(dt: f32) -> f32 {
    half_sine(dt, 0.0, 95.0, 1.05)
        + half_sine(dt, 80.0, 70.0, -0.4)
        + half_sine(dt, 210.0, 200.0, -0.3)
}

fn premature_qrs(dt: f32) -> f32 {
    half_sine(dt, 0.0, 125.0, 1.45)
        + half_sine(dt, 105.0, 55.0, -0.35)
        + half_sine(dt, 230.0, 230.0, -0.55)
}

fn paced_qrs(dt: f32) -> f32 {
    half_sine(dt, 6.0, 165.0, -1.15) + half_sine(dt, 230.0, 200.0, 0.35)
}

/// 局所の興奮による心内心電図の鋭い二相の振れ
fn egm_deflection(dt: f32, amplitude_mv: f32) -> f32 {
    half_sine(dt, 0.0, 8.0, amplitude_mv) + half_sine(dt, 8.0, 14.0, -0.6 * amplitude_mv)
}

/// 刺激のアーチファクトと、その後の戻り
fn egm_pace_artifact(dt: f32) -> f32 {
    spike(dt, 20.0) + half_sine(dt, 2.0, 22.0, -6.0)
}

fn egm_evoked(dt: f32) -> f32 {
    half_sine(dt, 12.0, 40.0, 7.0) + half_sine(dt, 52.0, 60.0, -2.5)
}

impl Shape {
    /// 型の始まりから `dt` ms 後の(体表・心房・心室)の値
    fn sample(self, dt: f32) -> [f32; CHANNELS] {
        match self {
            Shape::Atrial { egm_mv } => [
                half_sine(dt, 0.0, 90.0, 0.12),
                egm_deflection(dt, egm_mv),
                0.0,
            ],
            Shape::Fibrillatory { egm_mv } => [
                half_sine(dt, 0.0, 50.0, 0.08),
                egm_deflection(dt, egm_mv),
                0.0,
            ],
            Shape::Retrograde { egm_mv } => [
                half_sine(dt, 0.0, 80.0, -0.1),
                egm_deflection(dt, egm_mv),
                0.0,
            ],
            Shape::Signal { atrial, egm_mv } => {
                // ゆっくりした丸い振れ(局所の興奮の鋭い振れと見分けられるように)
                let value = half_sine(dt, 0.0, 70.0, egm_mv);
                if atrial {
                    [0.0, value, 0.0]
                } else {
                    [0.0, 0.0, value]
                }
            }
            Shape::AtrialSpike => [spike(dt, 0.9), egm_pace_artifact(dt), 0.0],
            Shape::AtrialPaced => [
                spike(dt, 0.9) + half_sine(dt, 10.0, 100.0, 0.14),
                egm_pace_artifact(dt) + 0.5 * egm_evoked(dt),
                0.0,
            ],
            Shape::Conducted { egm_mv } => [narrow_qrs(dt), 0.0, egm_deflection(dt, egm_mv)],
            Shape::Escape { egm_mv } => [wide_qrs(dt), 0.0, egm_deflection(dt, egm_mv)],
            Shape::Premature { egm_mv } => [premature_qrs(dt), 0.0, egm_deflection(dt, egm_mv)],
            Shape::Spike => [spike(dt, 1.5), 0.0, egm_pace_artifact(dt)],
            Shape::Paced => [
                spike(dt, 1.5) + paced_qrs(dt),
                0.0,
                egm_pace_artifact(dt) + egm_evoked(dt),
            ],
            Shape::Fusion => [
                spike(dt, 1.5) + 0.5 * paced_qrs(dt) + 0.5 * wide_qrs(dt),
                0.0,
                egm_pace_artifact(dt) + 0.6 * egm_evoked(dt),
            ],
        }
    }
}

impl WaveSynth {
    pub fn add(&mut self, tick: u64, shape: Shape) {
        self.active.push((tick, shape));
    }

    /// この刻みの値を計算してためる
    pub fn render(&mut self, tick: u64) {
        self.active
            .retain(|&(start, _)| tick - start < MAX_SHAPE_MS);
        let mut sum = [0.0_f32; CHANNELS];
        for &(start, shape) in &self.active {
            let values = shape.sample((tick - start) as f32);
            for (total, value) in sum.iter_mut().zip(values) {
                *total += value;
            }
        }
        self.samples.extend_from_slice(&sum);
    }

    /// ためた値を取り出す(1 刻みにつき `CHANNELS` 個)
    pub fn take(&mut self) -> Vec<f32> {
        std::mem::take(&mut self.samples)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renders_three_channels_per_tick() {
        let mut wave = WaveSynth::default();
        wave.add(0, Shape::Paced);
        for tick in 0..10 {
            wave.render(tick);
        }
        let samples = wave.take();
        assert_eq!(samples.len(), 10 * CHANNELS);
        assert!(wave.take().is_empty());
        // 最初の刻みは刺激のスパイク
        assert!(samples[0] > 1.0);
        assert!(samples[2] > 10.0);
    }

    #[test]
    fn baseline_is_flat_after_shapes_end() {
        let mut wave = WaveSynth::default();
        wave.add(0, Shape::Conducted { egm_mv: 8.0 });
        for tick in 0..700 {
            wave.render(tick);
        }
        let samples = wave.take();
        assert!(samples[600 * CHANNELS..].iter().all(|&v| v == 0.0));
        assert!(samples.iter().all(|v| v.is_finite()));
    }
}
