//! 表示用の波形。**採点にも状態のハッシュにも使わない。**
//! 10 ms ごと(100 Hz)に、1 点につき 7 つの値を出す。

/// 1 点あたりのチャンネルの数
pub const CHANNELS: usize = 7;
/// 点の間隔(ms)
pub const SAMPLE_INTERVAL_MS: u64 = 10;

/// 波形の 1 点。並びは `take_samples` が返す順
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct WaveSample {
    /// 気道内圧(Y ピース。cmH2O)
    pub paw_cmh2o: f32,
    /// 流量(Y ピース。L/min。患者へ向かう向きが正)
    pub flow_lpm: f32,
    /// 換気量(吸気の始まりからの正味の量。mL)
    pub volume_ml: f32,
    /// CO2(カプノグラム。mmHg)。ガス交換を足す手順までは 0
    pub co2_mmhg: f32,
    /// 食道内圧(胸腔内圧の、取り分で重み付けした平均。cmH2O)。解説の図だけで使う
    pub pes_cmh2o: f32,
    /// 吸気努力 Pmus(cmH2O)。吸気努力を足す手順までは 0。解説の図だけで使う
    pub pmus_cmh2o: f32,
    /// 肺胞内圧(取り分で重み付けした平均。cmH2O)。解説の図だけで使う
    pub palv_cmh2o: f32,
}

/// 取り出されるまで波形をためておく
#[derive(Clone, Debug, Default)]
pub struct Wave {
    samples: Vec<f32>,
}

impl Wave {
    pub fn push(&mut self, sample: WaveSample) {
        self.samples.extend_from_slice(&[
            sample.paw_cmh2o,
            sample.flow_lpm,
            sample.volume_ml,
            sample.co2_mmhg,
            sample.pes_cmh2o,
            sample.pmus_cmh2o,
            sample.palv_cmh2o,
        ]);
    }

    /// ためた値を取り出す(1 点につき `CHANNELS` 個)
    pub fn take(&mut self) -> Vec<f32> {
        std::mem::take(&mut self.samples)
    }

    /// ためた値を捨てる
    pub fn clear(&mut self) {
        self.samples.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seven_channels_per_sample() {
        let mut wave = Wave::default();
        wave.push(WaveSample {
            paw_cmh2o: 1.0,
            flow_lpm: 2.0,
            volume_ml: 3.0,
            co2_mmhg: 4.0,
            pes_cmh2o: 5.0,
            pmus_cmh2o: 6.0,
            palv_cmh2o: 7.0,
        });
        wave.push(WaveSample::default());
        let samples = wave.take();
        assert_eq!(samples.len(), 2 * CHANNELS);
        assert_eq!(&samples[..CHANNELS], &[1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0]);
        assert!(wave.take().is_empty());
    }
}
