//! 左室の壁運動(エリアごとの収縮の倍率)のテスト

use sim_cath::anatomy::wall::{self, from_flow, from_transmurality};
use sim_cath::anatomy::{CoronaryTree, HeartPose, TreeSpec};
use sim_cath::case::{
    Calcification, Collateral, CollateralKind, Cto, Infarct, InfarctPhase, Lesion, LesionKind,
    Morphology, Stump, VesselSizes, Wall, WallMotion, WallOverride,
};
use sim_cath::geom::{Vec3, distance};
use sim_cath::motion::{HeartMotion, WallMap};
use sim_cath::segment::{Dominance, Segment};

const OSTIA: [Vec3; 2] = [[-6.08, 1.63, 34.38], [-24.47, -19.41, 25.48]];

fn lesion(segment: Segment, kind: LesionKind, severity_pct: u32) -> Lesion {
    Lesion {
        segment,
        kind,
        position_pct: 30,
        severity_pct,
        length_dmm: 80,
        eccentricity_pct: 0,
        cto: None,
        morphology: Morphology::Smooth,
        calcification: Calcification::None,
        thrombus: 0,
        dissection: None,
    }
}

fn build(lesions: &[Lesion]) -> CoronaryTree {
    let spec = TreeSpec {
        dominance: Dominance::Right,
        size_pct: VesselSizes {
            lad: 100,
            lcx: 100,
            rca: 100,
        },
        tortuosity_pct: 30,
        variation_pct: 0,
        seed: 4,
        lesions: lesions.to_vec(),
        twigs_pct: 60,
        course_pct: 0,
        pd_reach_pct: None,
        lad_reach_pct: None,
        lm_length_pct: None,
        branch_tortuosity_pct: None,
        diagonals: None,
        proximal_d1: false,
        marginals: None,
        posterolaterals: None,
        ramus: None,
        rca_crook_mm: None,
        heart: HeartPose::default(),
    };
    CoronaryTree::build(&spec, OSTIA)
}

/// AHA 17 区域ごとの倍率(番号 1〜17 で引く)
fn segments(lesions: &[Lesion], spec: &Wall) -> [f64; 17] {
    wall::build(&build(lesions), spec, lesions).segments
}

fn at(s: &[f64; 17], n: usize) -> f64 {
    s[n - 1]
}

#[test]
fn flow_and_infarct_depth_set_the_grade() {
    // Gallagher 1984: 血流 100 % で正常・80 % で 約 0.85・約 20 % で無収縮・0 で奇異性
    assert!((from_flow(1.0) - 1.0).abs() < 1e-9);
    assert!((from_flow(0.8) - 0.85).abs() < 0.01);
    assert!(from_flow(0.2).abs() < 0.03);
    assert!((from_flow(0.0) + 0.39).abs() < 1e-9);
    // 梗塞が浅ければほぼ正常、壁の 75 % を超えると無収縮から奇異性
    assert!(from_transmurality(10.0) > 0.9);
    assert!(from_transmurality(75.0).abs() < 1e-9);
    assert!(from_transmurality(100.0) < -0.2);
}

#[test]
fn a_uniform_map_keeps_the_old_motion() {
    let tree = build(&[]);
    let plain = HeartMotion::new(tree.heart.frame, 70);
    let mut mapped = plain.clone();
    mapped.set_wall(WallMap::uniform());
    for point in tree.branches.iter().flat_map(|b| b.points.iter()) {
        for t in [0.0, 150.0, 300.0, 600.0] {
            let a = plain.displace(point.position, t);
            let b = mapped.displace(point.position, t);
            assert!(distance(a, b) < 1e-9);
        }
    }
}

#[test]
fn no_disease_is_normal_everywhere() {
    let s = segments(&[], &Wall::default());
    assert!(s.iter().all(|m| (m - 1.0).abs() < 0.02), "{s:?}");
}

#[test]
fn an_acute_lad_occlusion_stops_the_anterior_wall() {
    // 近位の前下行枝(#6)の閉塞: 前壁・前中隔の中部と心尖部・心尖が無収縮から奇異性
    let s = segments(
        &[lesion(Segment::S6, LesionKind::AcuteOcclusion, 100)],
        &Wall::default(),
    );
    for n in [7, 8, 13, 14, 17] {
        assert!(at(&s, n) < 0.3, "区域 {n}: {s:?}");
    }
    // 中ほど(#7)の閉塞では、対角枝の出る前壁の中部は残り、心尖の側が止まる
    let mid = segments(
        &[lesion(Segment::S7, LesionKind::AcuteOcclusion, 100)],
        &Wall::default(),
    );
    assert!(at(&mid, 7) > at(&s, 7), "{mid:?}");
    for n in [13, 14, 17] {
        assert!(at(&mid, n) < 0.3, "区域 {n}: {mid:?}");
    }
    // 下壁・下側壁は、急性期の遠隔の過収縮
    for n in [4, 5, 10, 11] {
        assert!(at(&s, n) > 1.08, "区域 {n}: {s:?}");
    }
}

#[test]
fn an_acute_rca_occlusion_stops_the_inferior_wall() {
    let s = segments(
        &[lesion(Segment::S1, LesionKind::AcuteOcclusion, 100)],
        &Wall::default(),
    );
    for n in [4, 10] {
        assert!(at(&s, n) < 0.3, "区域 {n}: {s:?}");
    }
    assert!(at(&s, 7) > 1.08, "{s:?}");
}

#[test]
fn a_chronic_infarct_without_stenosis_still_does_not_move() {
    let spec = Wall {
        infarcts: vec![Infarct {
            segment: Segment::S7,
            position_pct: 30,
            transmural_pct: 80,
            phase: InfarctPhase::Chronic,
        }],
        overrides: vec![],
    };
    let s = segments(&[], &spec);
    for n in [8, 13, 14, 17] {
        assert!(at(&s, n) < 0.3, "区域 {n}: {s:?}");
    }
    // 慢性期は遠隔の過収縮なし
    assert!((at(&s, 10) - 1.0).abs() < 0.05, "{s:?}");
}

#[test]
fn a_stenosis_lowers_motion_by_its_resting_flow() {
    // 90 % は安静時の血流 0.8 → ごく軽い低収縮(約 0.85)
    let s = segments(
        &[lesion(Segment::S6, LesionKind::Stenosis, 90)],
        &Wall::default(),
    );
    assert!((0.8..0.95).contains(&at(&s, 7)), "{s:?}");
    let s = segments(
        &[lesion(Segment::S6, LesionKind::Stenosis, 75)],
        &Wall::default(),
    );
    assert!(at(&s, 7) > 0.95, "{s:?}");
}

#[test]
fn collaterals_keep_a_cto_territory_moving() {
    let cto = |cc: u32| {
        let mut l = lesion(Segment::S1, LesionKind::Cto, 100);
        l.cto = Some(Cto {
            stump: Stump::Tapered,
            calcification: Calcification::None,
            bend_gt45: false,
            bridging: 0,
            collaterals: vec![Collateral {
                kind: CollateralKind::Septal,
                donor: Segment::S7,
                recipient: Segment::S4Pd,
                werner_cc: cc,
                rentrop: 3,
            }],
        });
        l
    };
    let good = segments(&[cto(2)], &Wall::default());
    let poor = segments(&[cto(0)], &Wall::default());
    assert!(at(&good, 10) > 0.8, "{good:?}");
    assert!(at(&poor, 10) < 0.5, "{poor:?}");
    // CTO は慢性なので、遠隔の過収縮は無い
    assert!((at(&good, 7) - 1.0).abs() < 0.05, "{good:?}");
}

#[test]
fn an_override_sets_one_segment() {
    let spec = Wall {
        infarcts: vec![],
        overrides: vec![WallOverride {
            lv_segment: 5,
            motion: WallMotion::Akinesis,
        }],
    };
    let s = segments(&[], &spec);
    assert!(at(&s, 5) < 0.35, "{s:?}");
    assert!(at(&s, 1) > 0.9 && at(&s, 13) > 0.95, "{s:?}");
}

#[test]
fn coronaries_over_an_akinetic_wall_barely_move() {
    let lesions = [lesion(Segment::S7, LesionKind::AcuteOcclusion, 100)];
    let tree = build(&lesions);
    let plain = HeartMotion::new(tree.heart.frame, 70);
    let mut ill = plain.clone();
    ill.set_wall(wall::build(&tree, &Wall::default(), &lesions).map);
    let lad = tree.branches.iter().find(|b| b.name == "LAD").expect("LAD");
    let distal: Vec<Vec3> = lad
        .points
        .iter()
        .filter(|p| p.segment == Some(Segment::S8))
        .map(|p| p.position)
        .collect();
    // 収縮末期のころ(R 波から 300 ms)の動きの大きさ
    let swing = |m: &HeartMotion| {
        distal
            .iter()
            .map(|&p| distance(m.displace(p, 0.0), m.displace(p, 300.0)))
            .sum::<f64>()
            / distal.len() as f64
    };
    let (normal, akinetic) = (swing(&plain), swing(&ill));
    assert!(normal > 2.0, "正常の動き {normal}");
    assert!(akinetic < 0.35 * normal, "{akinetic} / {normal}");
}

#[test]
fn an_acute_lcx_occlusion_stops_the_lateral_wall() {
    let s = segments(
        &[lesion(Segment::S11, LesionKind::AcuteOcclusion, 100)],
        &Wall::default(),
    );
    let lateral = (at(&s, 5) + at(&s, 6) + at(&s, 11) + at(&s, 12)) / 4.0;
    assert!(lateral < 0.5, "{s:?}");
    assert!(at(&s, 8) > 1.08, "{s:?}");
}
