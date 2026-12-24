//! 大動脈の形とカテーテルの道筋のテスト(JL・JR・IL × 大腿・右腕・左腕。IL は左右)

use sim_cath::aorta::{Aorta, AortaSpec};
use sim_cath::catheter::{Approach, CatheterKind, CatheterPath, CatheterSpec, build};
use sim_cath::geom::{Vec3, add_scaled, distance, dot, sub, unit_or};
use sim_cath::segment::Vessel;

fn aorta() -> Aorta {
    let spec: AortaSpec =
        serde_json::from_str(include_str!("fixtures/aorta.json")).expect("大動脈の指定を読める");
    Aorta::new(spec).expect("大動脈を作れる")
}

fn spec(kind: CatheterKind, vessel: Vessel, approach: Approach, size: f64) -> CatheterSpec {
    CatheterSpec {
        kind,
        approach,
        vessel: Some(vessel),
        size,
        french: 5.0,
        depth_mm: 2.5,
    }
}

fn catheter(kind: CatheterKind, vessel: Vessel, approach: Approach, size: f64) -> CatheterPath {
    build(&aorta(), &spec(kind, vessel, approach, size)).expect("道筋を作れる")
}

/// かけられる組み合わせ(IL は左右のどちらにも)
const ENGAGEMENTS: [(CatheterKind, Vessel); 4] = [
    (CatheterKind::Jl, Vessel::Lca),
    (CatheterKind::Il, Vessel::Lca),
    (CatheterKind::Il, Vessel::Rca),
    (CatheterKind::Jr, Vessel::Rca),
];
const APPROACHES: [Approach; 3] = [Approach::Femoral, Approach::RightArm, Approach::LeftArm];
const SIZES: [f64; 3] = [3.5, 4.0, 5.0];

#[test]
fn ostia_sit_at_the_measured_heights_and_angle() {
    let aorta = aorta();
    let left = aorta.ostium(Vessel::Lca);
    let right = aorta.ostium(Vessel::Rca);
    let height = |p: Vec3| dot(sub(p, aorta.spec.annulus), aorta.axis);
    assert!((height(left.position) - 14.0).abs() < 1e-6);
    assert!((height(right.position) - 17.0).abs() < 1e-6);
    let between = dot(left.outward, right.outward).acos().to_degrees();
    assert!((between - 123.0).abs() < 0.01, "左右の開き {between}");
    // 右の入口部は前を向き、左の入口部は患者の左を向く(+X 左・+Y 背中側)
    assert!(right.outward[1] < -0.8);
    assert!(left.outward[0] > 0.6);
    // 入口部は洞の壁の上にある
    let from_axis = |p: Vec3| {
        let rel = sub(p, aorta.spec.annulus);
        distance(rel, [0.0; 3]).powi(2) - dot(rel, aorta.axis).powi(2)
    };
    assert!((from_axis(left.position).sqrt() - aorta.radius_at(14.0)).abs() < 1e-6);
}

#[test]
fn lumen_radius_follows_the_named_regions() {
    let aorta = aorta();
    assert!((aorta.radius_at(0.0) - 12.5).abs() < 1e-9);
    assert!(aorta.radius_at(10.0) > 17.0);
    assert!((aorta.radius_at(20.0) - 14.5).abs() < 1e-6);
    assert!((aorta.radius_at((20.0 + aorta.arch_start) / 2.0) - 16.0).abs() < 0.2);
    assert!((aorta.radius_at(aorta.line.total() - 5.0) - 12.5).abs() < 1e-6);
    assert!(aorta.arch_start < aorta.arch_end);
}

#[test]
fn every_catheter_ends_in_its_ostium_and_is_smooth() {
    let aorta = aorta();
    for (kind, vessel) in ENGAGEMENTS {
        for approach in APPROACHES {
            for size in SIZES {
                let path = catheter(kind, vessel, approach, size);
                let label = format!("{kind:?} → {vessel:?} {approach:?} {size}");
                let ostium = aorta.ostium(vessel);
                let tip = *path.points.last().expect("点がある");
                let target = add_scaled(ostium.position, ostium.outward, 2.5);
                assert!(distance(tip, target) < 0.3, "{label} の先");
                assert_eq!(path.vessel, vessel);
                assert!(path.points.iter().flatten().all(|v| v.is_finite()));
                assert!(path.points.len() > 80);
                // 急に折れない(1 mm ごとの向きの変化が小さい = 曲がりの半径が 5 mm 以上)
                for w in path.points.windows(3) {
                    let a = unit_or(sub(w[1], w[0]), [1.0, 0.0, 0.0]);
                    let b = unit_or(sub(w[2], w[1]), [1.0, 0.0, 0.0]);
                    assert!(dot(a, b) > 0.98, "{label} が折れている");
                }
            }
        }
    }
}

#[test]
fn judkins_cannot_engage_the_other_coronary() {
    let aorta = aorta();
    let wrong_left = spec(CatheterKind::Jl, Vessel::Rca, Approach::Femoral, 4.0);
    let wrong_right = spec(CatheterKind::Jr, Vessel::Lca, Approach::Femoral, 4.0);
    assert!(build(&aorta, &wrong_left).is_err());
    assert!(build(&aorta, &wrong_right).is_err());
    // かける冠動脈を省くと、JL・IL は左、JR は右
    let default = |kind| {
        let spec = CatheterSpec {
            vessel: None,
            ..spec(kind, Vessel::Lca, Approach::Femoral, 4.0)
        };
        build(&aorta, &spec).expect("作れる").vessel
    };
    assert_eq!(default(CatheterKind::Jl), Vessel::Lca);
    assert_eq!(default(CatheterKind::Il), Vessel::Lca);
    assert_eq!(default(CatheterKind::Jr), Vessel::Rca);
}

#[test]
fn inside_the_aorta_the_catheter_stays_in_the_lumen() {
    let aorta = aorta();
    for (kind, vessel) in ENGAGEMENTS {
        for size in SIZES {
            let path = catheter(kind, vessel, Approach::Femoral, size);
            // 先の 4 mm(入口部の中)を除いて、内腔の中にある
            let inside = &path.points[..path.points.len() - 4];
            for &point in inside {
                let (along, away) = aorta.line.nearest(point);
                assert!(
                    away <= aorta.radius_at(along) + 1.2,
                    "{kind:?} {size}: 道のり {along:.0} で壁の外({away:.1} mm)"
                );
            }
        }
    }
}

#[test]
fn braced_catheters_lean_on_the_wall_opposite_the_ostium() {
    let aorta = aorta();
    for (kind, vessel) in ENGAGEMENTS {
        let path = catheter(kind, vessel, Approach::Femoral, 4.0);
        if kind == CatheterKind::Jr {
            // JR は対側の壁の支えが無い
            assert!(path.contact.is_none() && path.contact_angle_deg.is_none());
            continue;
        }
        let ostium = aorta.ostium(vessel);
        let contact = path.contact.expect("対側の壁にもたれる");
        let (along, away) = aorta.line.nearest(contact);
        assert!(dot(sub(contact, aorta.line.at(along)), ostium.outward) < 0.0);
        assert!(away > aorta.radius_at(along) - 3.0);
    }
}

#[test]
fn the_arm_meets_the_wall_at_the_angles_read_from_the_phantom_photographs() {
    let angle = |kind, approach, size| {
        catheter(kind, Vessel::Lca, approach, size)
            .contact_angle_deg
            .expect("角度がある")
    };
    // 模型の写真: JL 大腿 約 63°・JL 右腕 約 37°・IL 右腕 約 78°
    let jl_femoral = angle(CatheterKind::Jl, Approach::Femoral, 4.0);
    let jl_right_arm = angle(CatheterKind::Jl, Approach::RightArm, 4.0);
    let il_right_arm = angle(CatheterKind::Il, Approach::RightArm, 3.5);
    assert!((jl_femoral - 63.0).abs() < 3.0, "JL 大腿 {jl_femoral}");
    assert!((jl_right_arm - 37.0).abs() < 3.0, "JL 右腕 {jl_right_arm}");
    assert!((il_right_arm - 78.0).abs() < 3.0, "IL 右腕 {il_right_arm}");
    // 左腕からは、大腿と同じ形でよい
    let jl_left_arm = angle(CatheterKind::Jl, Approach::LeftArm, 4.0);
    assert!((jl_left_arm - jl_femoral).abs() < 1.0);
}

#[test]
fn a_longer_judkins_left_leans_higher_and_stands_steeper() {
    let aorta = aorta();
    let ostium = aorta.ostium(Vessel::Lca);
    let at = |size: f64| {
        let path = catheter(CatheterKind::Jl, Vessel::Lca, Approach::Femoral, size);
        let contact = path.contact.expect("当たる点");
        let height = aorta.line.nearest(contact).0 - ostium.along;
        let up = dot(path.tip_direction, aorta.axis);
        (height, path.contact_angle_deg.expect("角度"), up)
    };
    let (short_height, short_angle, short_up) = at(3.5);
    let (fit_height, fit_angle, fit_up) = at(4.0);
    let (long_height, long_angle, long_up) = at(5.0);
    // 合う長さ(JL 4)は、入口部より上の 1 点でもたれ、先はほぼ同軸(少し上)
    assert!(fit_height > 6.0, "JL 4 の当たる高さ {fit_height}");
    assert!((0.0..0.2).contains(&fit_up));
    // 長いと高い所にもたれて腕が立ち、かぎの底が下がって先が下から上がる
    assert!(long_height > fit_height + 10.0 && long_angle < fit_angle - 10.0);
    assert!(long_up > fit_up);
    // 短すぎると突っ張れず(角度が上限)、先が上を向く
    assert!(short_height < fit_height && short_angle > 80.0);
    assert!(short_up > fit_up + 0.05);
}

#[test]
fn ikari_left_crosses_lower_and_enters_more_coaxially_than_judkins_left() {
    let aorta = aorta();
    let ostium = aorta.ostium(Vessel::Lca);
    let jl = catheter(CatheterKind::Jl, Vessel::Lca, Approach::RightArm, 3.5);
    let il = catheter(CatheterKind::Il, Vessel::Lca, Approach::RightArm, 3.5);
    let height = |path: &CatheterPath| aorta.line.nearest(path.contact.expect("当たる点")).0;
    assert!(height(&il) < height(&jl) - 8.0);
    assert!(dot(il.tip_direction, ostium.outward) > dot(jl.tip_direction, ostium.outward));
    assert!(dot(il.tip_direction, ostium.outward) > 0.99);
    // IL は当たる点の上で、壁に長く沿う(壁から 2 mm 以内の点が 20 mm 以上続く)
    let near_wall = |path: &CatheterPath| {
        path.points
            .iter()
            .filter(|&&p| {
                let (along, away) = aorta.line.nearest(p);
                along < aorta.arch_start && away > aorta.radius_at(along) - 2.5
            })
            .count()
    };
    assert!(near_wall(&il) >= 20, "IL が壁に沿う長さ {}", near_wall(&il));
}

#[test]
fn ikari_left_also_engages_the_right_coronary_leaning_on_the_far_wall() {
    let aorta = aorta();
    let ostium = aorta.ostium(Vessel::Rca);
    let il = catheter(CatheterKind::Il, Vessel::Rca, Approach::RightArm, 3.5);
    let jr = catheter(CatheterKind::Jr, Vessel::Rca, Approach::RightArm, 4.0);
    assert!(il.contact.is_some() && jr.contact.is_none());
    // どちらも先は入口部へ向かい、少し下を向く
    for path in [&il, &jr] {
        assert!(dot(path.tip_direction, ostium.outward) > 0.95);
        assert!(dot(path.tip_direction, aorta.axis) < 0.0);
    }
}

#[test]
fn the_route_depends_on_the_approach() {
    let aorta = aorta();
    let far_end = aorta.line.at(aorta.line.total());
    let descending = aorta.line.at(aorta.arch_end + 60.0);
    let nearest_to = |path: &CatheterPath, target: Vec3| {
        path.points
            .iter()
            .map(|&p| distance(p, target))
            .fold(f64::MAX, f64::min)
    };
    let femoral = catheter(CatheterKind::Jl, Vessel::Lca, Approach::Femoral, 4.0);
    let right = catheter(CatheterKind::Il, Vessel::Lca, Approach::RightArm, 3.5);
    let left = catheter(CatheterKind::Jl, Vessel::Lca, Approach::LeftArm, 4.0);
    // 大腿から: 下行大動脈を足の側から上がる
    assert!(distance(femoral.points[0], far_end) < 14.0);
    assert!(nearest_to(&femoral, descending) < 14.0);
    // 右腕から: 腕頭動脈から入り、下行大動脈も弓の先も通らない
    let right_arm_end = *aorta.spec.brachiocephalic.last().expect("点がある");
    assert!(distance(right.points[0], right_arm_end) < 3.0);
    assert!(nearest_to(&right, descending) > 40.0);
    assert!(nearest_to(&right, aorta.line.at(aorta.arch_end)) > 30.0);
    // 左腕から: 左鎖骨下動脈から入り、下行大動脈は通らない
    let left_arm_end = *aorta.spec.left_subclavian.last().expect("点がある");
    assert!(distance(left.points[0], left_arm_end) < 3.0);
    assert!(nearest_to(&left, descending) > 30.0);
}
