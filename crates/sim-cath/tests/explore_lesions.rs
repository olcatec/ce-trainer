//! 「バーチャル冠動脈」(2026-12-16)のための確かめ: 利用者が任意の区域・位置に、いくつでも・どの種類でも病変を置ける。
//! 優位の型・種・病変の組み合わせを回して、木の点・流れ・病変のまわりの形に NaN や無限大(届かない時間の 1e9 相当を除く)が出ないこと

use sim_cath::anatomy::{CoronaryTree, HeartPose, TreeSpec};
use sim_cath::case::{
    Calcification, Collateral, CollateralKind, Cto, Dissection, Lesion, LesionKind, Morphology,
    Stump, VesselSizes,
};
use sim_cath::geom::Vec3;
use sim_cath::segment::{Dominance, Segment};

const OSTIA: [Vec3; 2] = [[-6.08, 1.63, 34.38], [-24.47, -19.41, 25.48]];

fn lesion(segment: Segment, kind: LesionKind, position_pct: u32, severity_pct: u32) -> Lesion {
    Lesion {
        segment,
        kind,
        position_pct,
        severity_pct,
        length_dmm: 120,
        eccentricity_pct: 40,
        cto: None,
        morphology: Morphology::Smooth,
        calcification: Calcification::None,
        thrombus: 0,
        dissection: None,
    }
}

fn spec(dominance: Dominance, seed: u64, lesions: Vec<Lesion>) -> TreeSpec {
    TreeSpec {
        dominance,
        size_pct: VesselSizes {
            lad: 100,
            lcx: 100,
            rca: 100,
        },
        tortuosity_pct: 40,
        variation_pct: 60,
        seed,
        lesions,
        twigs_pct: 80,
        course_pct: 70,
        pd_reach_pct: None,
        lad_reach_pct: None,
        lm_length_pct: None,
        branch_tortuosity_pct: Some(50),
        diagonals: Some(2),
        proximal_d1: false,
        marginals: Some(2),
        posterolaterals: None,
        ramus: Some(1),
        rca_crook_mm: None,
        heart: HeartPose::default(),
    }
}

fn assert_finite(tree: &CoronaryTree, what: &str) {
    for branch in &tree.branches {
        for p in &branch.points {
            assert!(p.position.iter().all(|v| v.is_finite()), "{what}: 位置");
            assert!(
                p.radius_mm.is_finite() && p.radius_mm >= 0.0,
                "{what}: 半径"
            );
            assert!(!p.arrival_ms.is_nan(), "{what}: 届く時間");
            assert!(
                p.density.is_finite() && (0.0..=1.0).contains(&p.density),
                "{what}: 濃さ {}",
                p.density
            );
            assert!(!p.cross_arrival_ms.is_nan(), "{what}: 側副の時間");
            assert!(p.cross_density.is_finite(), "{what}: 側副の濃さ");
        }
    }
    for feature in &tree.features {
        for p in &feature.points {
            assert!(p.position.iter().all(|v| v.is_finite()), "{what}: 形の位置");
            assert!(p.radius_mm.is_finite(), "{what}: 形の半径");
            assert!(
                !p.delay_ms.is_nan() && p.level.is_finite(),
                "{what}: 形の濃さ"
            );
        }
    }
    for a in tree.acceptance {
        assert!(
            a.is_finite() && (0.0..=1.0).contains(&a),
            "{what}: 受け入れ {a}"
        );
    }
}

const DOMINANCES: [Dominance; 3] = [Dominance::Right, Dominance::Balanced, Dominance::Left];

#[test]
fn every_segment_every_position() {
    // 区域ごとに、始まり・中ほど・終わりに 1 つずつ(同じ区域に 3 つ)。木に無い区域は読み飛ばされる
    for dominance in DOMINANCES {
        for seed in [1, 7, 42] {
            for segment in Segment::ALL {
                let lesions = [0, 50, 100]
                    .into_iter()
                    .map(|pct| lesion(segment, LesionKind::Stenosis, pct, 90))
                    .collect();
                let tree = CoronaryTree::build(&spec(dominance, seed, lesions), OSTIA);
                assert_finite(&tree, &format!("{dominance:?} {seed} #{segment:?}"));
            }
        }
    }
}

#[test]
fn overlapping_and_mixed_kinds() {
    // 同じ所に重ねた病変・血栓・解離・石灰化・形・急性閉塞・CTO と側副を、1 本の木に 6 つ
    let mut thrombus = lesion(Segment::S1, LesionKind::Stenosis, 50, 75);
    thrombus.thrombus = 4;
    thrombus.morphology = Morphology::Ulcerated;
    let mut dissection = lesion(Segment::S1, LesionKind::Stenosis, 55, 90);
    dissection.dissection = Some(Dissection::NhlbiD);
    dissection.calcification = Calcification::Severe;
    let mut cto = lesion(Segment::S6, LesionKind::Cto, 40, 100);
    cto.cto = Some(Cto {
        stump: Stump::Blunt,
        calcification: Calcification::Mild,
        bend_gt45: true,
        bridging: 3,
        collaterals: vec![Collateral {
            kind: CollateralKind::Septal,
            donor: Segment::S4Pd,
            recipient: Segment::S7,
            werner_cc: 2,
            rentrop: 3,
        }],
    });
    let mut scad = lesion(Segment::S7, LesionKind::Stenosis, 60, 75);
    scad.dissection = Some(Dissection::Scad2a);
    scad.morphology = Morphology::Multiple;
    let occlusion = lesion(Segment::S11, LesionKind::AcuteOcclusion, 30, 100);
    let mut overhang = lesion(Segment::S13, LesionKind::Stenosis, 70, 99);
    overhang.morphology = Morphology::Overhanging;
    let lesions = vec![thrombus, dissection, cto, scad, occlusion, overhang];
    for dominance in DOMINANCES {
        for seed in [3, 11, 2026] {
            let tree = CoronaryTree::build(&spec(dominance, seed, lesions.clone()), OSTIA);
            assert_finite(&tree, &format!("{dominance:?} {seed}"));
        }
    }
}
