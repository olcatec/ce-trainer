//! 正解と、症例のうち採点に関わる値(整数だけ)のハッシュ。
//!
//! 形・濃さ・動き(浮動小数)は入れない。同じ症例なら、どの端末でも同じ値になる。

use sim_common::hash::Fnv;

use crate::case::{Case, LesionKind};
use crate::segment::{Dominance, Segment, Vessel};

/// 回答が正解か(受け付ける区域のどれかと同じなら正解)
pub fn is_correct(case: &Case, choice: Segment) -> bool {
    case.quiz.accept.contains(&choice)
}

/// 採点に関わる値のハッシュ(16 桁の 16 進)。リプレイと動画の一覧に記録する
pub fn truth_hash(case: &Case) -> String {
    let mut h = Fnv::default();
    h.write_u64(u64::from(case.version));
    h.write_u64(case.seed_value());
    h.write_u64(match case.anatomy.dominance {
        Dominance::Right => 1,
        Dominance::Left => 2,
        Dominance::Balanced => 3,
    });
    h.write_u64(match case.injection.vessel {
        Vessel::Lca => 1,
        Vessel::Rca => 2,
    });
    // 角度は負の値があるので、ずらして入れる
    h.write_u64((i64::from(case.view.lao_ddeg) + 10_000) as u64);
    h.write_u64((i64::from(case.view.cranial_ddeg) + 10_000) as u64);
    h.write_u64(u64::from(case.patient.heart_rate_bpm));
    h.write_u64(u64::from(case.clip.fps));
    h.write_u64(u64::from(case.clip.duration_ms));
    h.write_u64(u64::from(case.injection.start_ms));
    h.write_u64(case.lesions.len() as u64);
    for lesion in &case.lesions {
        h.write_u64(lesion.segment.code());
        h.write_u64(match lesion.kind {
            LesionKind::Stenosis => 1,
            LesionKind::Cto => 2,
            LesionKind::AcuteOcclusion => 3,
        });
        h.write_u64(u64::from(lesion.severity_pct));
        h.write_u64(u64::from(lesion.position_pct));
        h.write_u64(u64::from(lesion.length_dmm));
    }
    for list in [&case.quiz.answer, &case.quiz.accept] {
        h.write_u64(list.len() as u64);
        for segment in list {
            h.write_u64(segment.code());
        }
    }
    h.hex()
}
