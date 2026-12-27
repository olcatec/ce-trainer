//! 病変の長さの中での、狭まりの重み(0〜1)。中ほどの平らな所は 1、端へ向かって なめらかに 0 へ。
//! 近位と遠位で、平らな所と端の長さを別に持つ(先細りの断端・切り立った肩・SCAD の長い狭窄)。

use crate::case::{Dissection, Lesion, Morphology, Stump};

#[derive(Clone, Copy, Debug)]
pub(crate) struct Profile {
    /// 長さの半分(mm)
    pub half: f64,
    pub flat_proximal: f64,
    pub flat_distal: f64,
    pub edge_proximal: f64,
    pub edge_distal: f64,
}

/// 切り立った肩の、傾きの長さ(mm)
const STEEP_MM: f64 = 0.4;

impl Profile {
    pub fn of(lesion: &Lesion) -> Profile {
        let mut half = (f64::from(lesion.length_dmm) / 20.0).max(1.5);
        let mut flat_share = 0.4;
        match lesion.dissection {
            // SCAD 2 型: 20 mm を超える長い、滑らかな狭窄(Saw 2014)
            Some(Dissection::Scad2a | Dissection::Scad2b) => {
                half = half.max(13.0);
                flat_share = 0.75;
            }
            // SCAD 3 型: 20 mm 未満の限局した狭窄
            Some(Dissection::Scad3) => half = half.clamp(3.0, 9.5),
            _ => {}
        }
        let flat = half * flat_share;
        let mut profile = Profile {
            half,
            flat_proximal: flat,
            flat_distal: flat,
            edge_proximal: half,
            edge_distal: half,
        };
        // CTO の先細りの断端は、近位の側へ長く細くなる。鈍な断端は急に途切れる
        match lesion.cto.as_ref().map(|c| c.stump) {
            Some(Stump::Tapered) => profile.edge_proximal = 2.0 * half,
            Some(Stump::Blunt) => profile.edge_proximal = flat,
            None => {}
        }
        // 血栓の閉塞は、凸の形で急に途切れる。張り出した縁は、近位の肩が切り立つ
        let abrupt = lesion.thrombus >= 5
            || lesion.dissection == Some(Dissection::NhlbiF)
            || lesion.morphology == Morphology::Overhanging;
        if abrupt {
            profile.edge_proximal = flat + STEEP_MM;
        }
        match lesion.dissection {
            // SCAD 4 型の閉塞は、先細りで消える
            Some(Dissection::Scad4) => profile.edge_proximal = 2.0 * half,
            // 2B 型は枝の先まで続く
            Some(Dissection::Scad2b) => {
                profile.flat_distal = f64::INFINITY;
                profile.edge_distal = f64::INFINITY;
            }
            _ => {}
        }
        profile
    }

    /// 多発の不整が及ぶ範囲の半長(mm)
    pub fn multiple_half_mm(&self) -> f64 {
        2.2 * self.half
    }

    /// 病変の中ほどからの距離 offset_mm での重み
    pub fn weight(&self, offset_mm: f64) -> f64 {
        let (flat, edge) = if offset_mm < 0.0 {
            (self.flat_proximal, self.edge_proximal)
        } else {
            (self.flat_distal, self.edge_distal)
        };
        let u = offset_mm.abs();
        if u <= flat {
            1.0
        } else if u >= edge {
            0.0
        } else {
            let t = (u - flat) / (edge - flat);
            let c = libm::cos(t * core::f64::consts::FRAC_PI_2);
            c * c
        }
    }

    /// 近位の肩(狭まり始め)の位置(中ほどからの距離。負)
    pub fn proximal_shoulder(&self) -> f64 {
        -self.flat_proximal
    }
}
