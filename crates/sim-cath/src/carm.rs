//! C アームの幾何と、検出器の画素への投影。
//!
//! 座標は患者の座標(mm・+X 左・+Y 背中側・+Z 頭側)で、アイソセンターを原点に置く。
//! 角度の符号は DICOM(LAO が正・頭側が正)。レンダラー(apps/web/src/sim/cath/xray/carmCamera.ts)と同じ式で、
//! 表示は検出器の側から見た向き(患者の左が画像の右)。画素は左上が原点・y は下向き。

use libm::{atan, cos, sin, sqrt, tan};

use crate::case::View;
use crate::units::ddeg_to_rad;

/// 線源からアイソセンターまで(mm)
pub const SOURCE_TO_ISO_MM: f64 = 780.0;
/// 線源から検出器まで(mm)
pub const SOURCE_TO_DETECTOR_MM: f64 = 1150.0;

pub type Vec3 = [f64; 3];

fn dot(a: Vec3, b: Vec3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn cross(a: Vec3, b: Vec3) -> Vec3 {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

fn normalize(a: Vec3) -> Vec3 {
    let length = sqrt(dot(a, a));
    [a[0] / length, a[1] / length, a[2] / length]
}

/// 1 つの角度での投影
#[derive(Clone, Copy, Debug)]
pub struct Projection {
    source: Vec3,
    /// 線源から検出器へ向かう単位ベクトル
    beam: Vec3,
    /// 画像の右(表示の向き)・上の単位ベクトル
    right: Vec3,
    up: Vec3,
    /// 画像の半分が、ビームに沿った距離 1 に対して張る幅
    half_tan: f64,
    size_px: f64,
}

/// 画素の位置と、線源からの奥行き(mm)
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Projected {
    pub x_px: f64,
    pub y_px: f64,
    pub depth_mm: f64,
}

impl Projection {
    pub fn new(view: &View, size_px: u32) -> Self {
        let a = ddeg_to_rad(view.lao_ddeg);
        let b = ddeg_to_rad(view.cranial_ddeg);
        let beam = [sin(a) * cos(b), -cos(a) * cos(b), sin(b)];
        // レンダラーと同じく、頭側(+Z)を画像の上にする
        let camera_right = normalize(cross(beam, [0.0, 0.0, 1.0]));
        let up = cross(camera_right, beam);
        Projection {
            source: [
                -beam[0] * SOURCE_TO_ISO_MM,
                -beam[1] * SOURCE_TO_ISO_MM,
                -beam[2] * SOURCE_TO_ISO_MM,
            ],
            beam,
            // 表示は検出器の側から見るので、線源から見た右の逆
            right: [-camera_right[0], -camera_right[1], -camera_right[2]],
            up,
            half_tan: f64::from(view.fov_mm) / 2.0 / SOURCE_TO_DETECTOR_MM,
            size_px: f64::from(size_px),
        }
    }

    /// 患者の座標の点を、画素へ投影する
    pub fn project(&self, point: Vec3) -> Projected {
        let rel = [
            point[0] - self.source[0],
            point[1] - self.source[1],
            point[2] - self.source[2],
        ];
        let depth = dot(rel, self.beam);
        let u = dot(rel, self.right) / (depth * self.half_tan);
        let v = dot(rel, self.up) / (depth * self.half_tan);
        Projected {
            x_px: (u + 1.0) / 2.0 * self.size_px,
            y_px: (1.0 - v) / 2.0 * self.size_px,
            depth_mm: depth,
        }
    }

    /// 線源から検出器へ向かう向き
    pub fn beam(&self) -> Vec3 {
        self.beam
    }

    /// 画角(度)
    pub fn field_angle_deg(&self) -> f64 {
        2.0 * atan(self.half_tan) * 180.0 / core::f64::consts::PI
    }

    /// アイソセンターでの 1 画素の大きさ(mm)
    pub fn pixel_size_at_iso_mm(&self) -> f64 {
        2.0 * self.half_tan * SOURCE_TO_ISO_MM / self.size_px
    }

    /// 向き `direction`(単位ベクトル)の線分が、この角度でどれだけ短く写るか(1: 短縮なし〜0: 点に写る)
    pub fn foreshortening(&self, direction: Vec3) -> f64 {
        let along = dot(normalize(direction), self.beam);
        sqrt((1.0 - along * along).max(0.0))
    }
}

/// 角度(度)から画角の正接。テストと文書で使う
pub fn half_field_tan(fov_mm: u32) -> f64 {
    tan(atan(f64::from(fov_mm) / 2.0 / SOURCE_TO_DETECTOR_MM))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn view(lao: i32, cranial: i32) -> View {
        View {
            lao_ddeg: lao,
            cranial_ddeg: cranial,
            fov_mm: 180,
        }
    }

    #[test]
    fn isocenter_projects_to_the_image_centre() {
        for (lao, cranial) in [(0, 0), (-300, -250), (500, 300), (450, -300)] {
            let p = Projection::new(&view(lao, cranial), 512).project([0.0, 0.0, 0.0]);
            assert!((p.x_px - 256.0).abs() < 1e-9);
            assert!((p.y_px - 256.0).abs() < 1e-9);
            assert!((p.depth_mm - SOURCE_TO_ISO_MM).abs() < 1e-9);
        }
    }

    #[test]
    fn frontal_view_shows_patient_left_on_image_right_and_head_up() {
        let ap = Projection::new(&view(0, 0), 512);
        assert!(ap.project([30.0, 0.0, 0.0]).x_px > 256.0);
        assert!(ap.project([0.0, 0.0, 30.0]).y_px < 256.0);
        let beam = ap.beam();
        assert!(beam[0].abs() < 1e-12 && (beam[1] + 1.0).abs() < 1e-12);
    }

    #[test]
    fn field_angle_and_pixel_size() {
        let p = Projection::new(&view(0, 0), 512);
        assert!((p.field_angle_deg() - 8.95).abs() < 0.01);
        assert!((p.pixel_size_at_iso_mm() - 0.2385).abs() < 0.001);
        assert!((half_field_tan(180) - 90.0 / 1150.0).abs() < 1e-12);
    }

    #[test]
    fn magnification_grows_towards_the_source() {
        let ap = Projection::new(&view(0, 0), 512);
        // 背中側(線源に近い)の点ほど、中心から遠くに写る
        let near = ap.project([20.0, 100.0, 0.0]).x_px - 256.0;
        let far = ap.project([20.0, -100.0, 0.0]).x_px - 256.0;
        assert!(near > far && far > 0.0);
    }

    #[test]
    fn foreshortening_is_one_across_the_beam_and_zero_along_it() {
        let ap = Projection::new(&view(0, 0), 512);
        assert!((ap.foreshortening([1.0, 0.0, 0.0]) - 1.0).abs() < 1e-12);
        assert!(ap.foreshortening([0.0, 1.0, 0.0]) < 1e-9);
    }

    /// レンダラー(three.js のカメラ)と同じ値になることを、両方のテストで同じ数で確かめる
    /// (apps/web/src/sim/cath/xray/__tests__/xray.test.ts の「コアと同じ投影」)
    #[test]
    fn matches_the_renderer_fixture() {
        let p = Projection::new(&view(500, 300), 512).project([10.0, -20.0, 30.0]);
        let q = Projection::new(&view(-300, -250), 512).project([-15.0, 25.0, -40.0]);
        assert!((p.x_px - FIXTURE[0]).abs() < 1e-3 && (p.y_px - FIXTURE[1]).abs() < 1e-3);
        assert!((q.x_px - FIXTURE[2]).abs() < 1e-3 && (q.y_px - FIXTURE[3]).abs() < 1e-3);
    }

    const FIXTURE: [f64; 4] = [220.2087, 192.7217, 149.6564, 432.1907];
}
