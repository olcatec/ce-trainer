//! 胸壁と胸腔内圧。胸壁は区画ごとに持つ(片側だけに量が入ると、その側の胸腔内圧が大きく上がる)。
//!
//! ```text
//! Ppl_i = Ppl0 + Ecw_i · (V_i + Vpx_i) − Pmus + (反対側の気胸からの押し)     (Ppl0 = −PL0、Ecw_i = Ecw / w_i)
//! ```

/// 1 つの区画の胸壁
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ChestWall {
    /// その区画の胸壁のエラスタンス(cmH2O/L)。全体の値を取り分で割ったもの
    pub ecw_cpl: f64,
    /// 力を抜いたときの胸腔内圧(cmH2O)。`−PL0`
    pub ppl0_cmh2o: f64,
}

impl ChestWall {
    /// `ecw_total_cpl` は胸壁全体のエラスタンス、`w` は区画の取り分(0〜1)
    pub fn new(ecw_total_cpl: f64, w: f64, pl0_cmh2o: f64) -> Self {
        ChestWall {
            ecw_cpl: ecw_total_cpl / w,
            ppl0_cmh2o: -pl0_cmh2o,
        }
    }

    /// 胸腔内圧(cmH2O)。`vpx_l` はその側の胸腔の空気の量、`pmus_cmh2o` は吸気筋の圧(吸気で正)、
    /// `push_cmh2o` は反対側の気胸からの押し(どれも、無ければ 0)
    pub fn ppl_cmh2o(&self, volume_l: f64, vpx_l: f64, pmus_cmh2o: f64, push_cmh2o: f64) -> f64 {
        self.ppl0_cmh2o + self.ecw_cpl * (volume_l + vpx_l) - pmus_cmh2o + push_cmh2o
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
        let whole = ChestWall::new(5.0, 1.0, 3.0);
        for w in [0.55, 0.45] {
            let part = ChestWall::new(5.0, w, 3.0);
            let a = whole.ppl_cmh2o(0.6, 0.0, 2.0, 0.0);
            let b = part.ppl_cmh2o(0.6 * w, 0.0, 2.0, 0.0);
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
}
