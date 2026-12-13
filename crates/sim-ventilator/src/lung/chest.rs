//! 胸壁と胸腔内圧。胸壁は区画ごとに持つ(片側だけに量が入ると、その側の胸腔内圧が大きく上がる)。
//!
//! ```text
//! Ppl_i = Ppl0 + Ecw_i · (V_i + Vpx_i) + Pcap_i − Pmus + k_med · Ecw_j · Vpx_j     (Ppl0 = −PL0、Ecw_i = Ecw / w_i)
//! Pcap_i = Ecw_i · x³ / (3 · Vs_i²)      x = max(0, V_i + Vpx_i + k_med · Vpx_j − Vcap_i)
//! rise_i = Ecw_i · Vpx_i + Pcap_i         (気胸の分のその側の上がり)
//! ```
//!
//! `Pcap` は片側の胸郭(半胸郭)の容量の限界。限界を超えた分のエラスタンスは `Ecw_i · (1 + x² / Vs_i²)` で、
//! 急に硬くなる。`Vcap_i = w_i · Vcap`・`Vs_i = w_i · Vs`(左右が同じ割合なら、1 つの胸郭と同じ)。
//! 反対側の胸腔の空気は縦隔を押し、この側の胸郭を `k_med · Vpx_j` だけ狭くする(縦隔の偏り)。
//! 気胸の分は、胸腔に空気があるときだけ計算する(ほかの症例の換気には効かない)。
//!
//! 連鎖: 漏れ → 気胸の側の空気が増える → 反対側の胸郭が狭くなり、限界を超えて硬くなる → 気道内圧が上がる
//! → 気胸の側の肺も吸気で膨らみ、経肺圧が正になって、また漏れる

/// 1 つの区画の胸壁
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ChestWall {
    /// その区画の胸壁のエラスタンス(cmH2O/L)。全体の値を取り分で割ったもの
    pub ecw_cpl: f64,
    /// 力を抜いたときの胸腔内圧(cmH2O)。`−PL0`
    pub ppl0_cmh2o: f64,
    /// 片側の胸郭の容量の限界 `Vcap_i`(L。力を抜いたときからの、肺と胸腔の空気の量の和)
    pub cap_l: f64,
    /// 限界を超えた後の硬くなり方の幅 `Vs_i`(L)
    pub stiff_l: f64,
}

impl ChestWall {
    /// `ecw_total_cpl` は胸壁全体のエラスタンス、`w` は区画の取り分(0〜1)。容量の限界は無い
    pub fn new(ecw_total_cpl: f64, w: f64, pl0_cmh2o: f64) -> Self {
        ChestWall {
            ecw_cpl: ecw_total_cpl / w,
            ppl0_cmh2o: -pl0_cmh2o,
            cap_l: f64::MAX,
            stiff_l: 1.0,
        }
    }

    /// 容量の限界を持たせる。`cap_total_l`・`stiff_total_l` は左右の合計、`w` は区画の取り分
    pub fn with_capacity(self, cap_total_l: f64, stiff_total_l: f64, w: f64) -> Self {
        ChestWall {
            cap_l: cap_total_l * w,
            stiff_l: stiff_total_l * w,
            ..self
        }
    }

    /// 胸腔内圧(cmH2O)。`vpx_l` はその側の胸腔の空気の量、`pmus_cmh2o` は吸気筋の圧(吸気で正)、
    /// `push_cmh2o` は反対側の気胸からの押し(どれも、無ければ 0)。容量の限界は `rise_cmh2o` に入れる
    pub fn ppl_cmh2o(&self, volume_l: f64, vpx_l: f64, pmus_cmh2o: f64, push_cmh2o: f64) -> f64 {
        self.ppl0_cmh2o + self.ecw_cpl * (volume_l + vpx_l) - pmus_cmh2o + push_cmh2o
    }

    /// 容量の限界を超えた分の圧 `Pcap_i`(cmH2O)。`shift_l` は縦隔がこの側へ寄って狭くなった量
    pub fn cap_cmh2o(&self, volume_l: f64, vpx_l: f64, shift_l: f64) -> f64 {
        let over_l = (volume_l + vpx_l + shift_l - self.cap_l).max(0.0);
        if over_l <= 0.0 {
            return 0.0;
        }
        self.ecw_cpl * over_l * over_l * over_l / (3.0 * self.stiff_l * self.stiff_l)
    }

    /// 気胸の分のその側の胸腔内圧の上がり `rise_i = Ecw_i · Vpx_i + Pcap_i`(cmH2O)
    pub fn rise_cmh2o(&self, volume_l: f64, vpx_l: f64, shift_l: f64) -> f64 {
        self.ecw_cpl * vpx_l + self.cap_cmh2o(volume_l, vpx_l, shift_l)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn relaxed_pleural_pressure_is_minus_pl0() {
        let chest = ChestWall::new(5.0, 1.0, 3.0);
        assert_eq!(chest.ppl_cmh2o(0.0, 0.0, 0.0, 0.0), -3.0);
        assert_eq!(chest.ppl_cmh2o(0.5, 0.0, 0.0, 0.0), -0.5);
    }

    /// 左右が同じ割合で膨らむとき(V_i = w_i · V)は、胸壁を 1 つで持つ式と同じ
    #[test]
    fn split_matches_single_chest_wall() {
        let whole = ChestWall::new(5.0, 1.0, 3.0).with_capacity(1.0, 0.4, 1.0);
        for w in [0.55, 0.45] {
            let part = ChestWall::new(5.0, w, 3.0).with_capacity(1.0, 0.4, w);
            let a = whole.ppl_cmh2o(0.6, 0.0, 2.0, 0.0);
            let b = part.ppl_cmh2o(0.6 * w, 0.0, 2.0, 0.0);
            assert!((a - b).abs() < 1e-12);
            let a = whole.rise_cmh2o(0.6, 0.7, 0.0);
            let b = part.rise_cmh2o(0.6 * w, 0.7 * w, 0.0);
            assert!((a - b).abs() < 1e-12);
        }
    }

    /// 吸気筋の圧は胸腔内圧を下げ、胸腔の空気と反対側からの押しは上げる
    #[test]
    fn effort_air_and_push() {
        let chest = ChestWall::new(5.0, 0.5, 3.0);
        let base = chest.ppl_cmh2o(0.2, 0.0, 0.0, 0.0);
        assert!(chest.ppl_cmh2o(0.2, 0.0, 5.0, 0.0) < base);
        assert!((chest.ppl_cmh2o(0.2, 0.1, 0.0, 0.0) - base - 1.0).abs() < 1e-12);
        assert!((chest.ppl_cmh2o(0.2, 0.0, 0.0, 0.7) - base - 0.7).abs() < 1e-12);
    }

    /// 容量の限界: 超えるまでは `Ecw_i · Vpx_i` だけ。超えた分の傾きは `Ecw_i · (1 + x² / Vs_i²)`
    #[test]
    fn capacity_stiffens_beyond_limit() {
        let chest = ChestWall::new(5.0, 0.5, 3.0).with_capacity(1.0, 0.2, 0.5);
        // Vcap_i 0.5 L・Vs_i 0.1 L・Ecw_i 10
        assert_eq!(chest.cap_cmh2o(0.2, 0.3, 0.0), 0.0);
        assert!((chest.rise_cmh2o(0.2, 0.3, 0.0) - 3.0).abs() < 1e-12);
        let h = 1e-6;
        let slope =
            (chest.rise_cmh2o(0.2, 0.4 + h, 0.0) - chest.rise_cmh2o(0.2, 0.4 - h, 0.0)) / (2.0 * h);
        // x = 0.1 L → 10 · (1 + 1) = 20
        assert!((slope - 20.0).abs() < 1e-5);
        // 限界の無い胸壁は、どこまでも 0
        assert_eq!(ChestWall::new(5.0, 0.5, 3.0).cap_cmh2o(5.0, 5.0, 0.0), 0.0);
    }
}
