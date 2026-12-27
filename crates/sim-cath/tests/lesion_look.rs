//! 病変の見え方(形・石灰化・血栓・解離・CTO の側副血行路)のテスト

use sim_cath::anatomy::collateral::DISTAL_CALIBER;
use sim_cath::anatomy::{CoronaryTree, Feature, FeatureKind, HeartPose, TreeBranch, TreeSpec};
use sim_cath::case::{
    Calcification, Collateral, CollateralKind, Cto, Dissection, Lesion, LesionKind, Morphology,
    Stump, VesselSizes,
};
use sim_cath::geom::{Vec3, distance};
use sim_cath::segment::{Dominance, Segment, Vessel};

const OSTIA: [Vec3; 2] = [[-6.08, 1.63, 34.38], [-24.47, -19.41, 25.48]];

fn lesion(segment: Segment, severity_pct: u32) -> Lesion {
    Lesion {
        segment,
        kind: if severity_pct == 100 {
            LesionKind::AcuteOcclusion
        } else {
            LesionKind::Stenosis
        },
        position_pct: 50,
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

fn build(lesions: Vec<Lesion>) -> CoronaryTree {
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
        lesions,
        twigs_pct: 0,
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

fn branch<'a>(tree: &'a CoronaryTree, name: &str) -> &'a TreeBranch {
    tree.branches.iter().find(|b| b.name == name).expect("枝")
}

fn of(tree: &CoronaryTree, kind: FeatureKind) -> Vec<&Feature> {
    tree.features.iter().filter(|f| f.kind == kind).collect()
}

/// 形の点が、借りた木の点の内腔の中に収まっているか(欠損は内腔の造影剤を引くので、はみ出すと負になる)
fn inside_lumen(tree: &CoronaryTree, feature: &Feature) -> bool {
    feature.points.iter().all(|p| {
        let (b, i) = p.anchor.expect("借りる点");
        let lumen = &tree.branches[b].points[i];
        distance(p.position, lumen.position) + p.radius_mm <= lumen.radius_mm.max(0.3) + 0.35
    })
}

#[test]
fn a_smooth_stenosis_has_no_extra_shapes() {
    let tree = build(vec![lesion(Segment::S7, 75)]);
    assert!(tree.features.is_empty());
}

#[test]
fn severe_calcification_is_a_wall_shell_and_mild_a_smaller_arc() {
    let mut severe = lesion(Segment::S7, 75);
    severe.calcification = Calcification::Severe;
    let mut mild = severe.clone();
    mild.calcification = Calcification::Mild;
    let tree = build(vec![severe]);
    let shells = of(&tree, FeatureKind::Calcium);
    assert!(shells.len() >= 18, "{}", shells.len());
    assert!(of(&build(vec![mild]), FeatureKind::Calcium).len() < shells.len() / 2);
    // 殻は壁の外側(正常な半径のすぐ外)にあり、造影剤によらず写る(届く時間は無い)
    let lad = branch(&tree, "LAD");
    for point in shells.iter().flat_map(|f| f.points.iter()) {
        assert!(point.arrival_ms.is_infinite());
        assert!(point.density > 1.0);
        let nearest = lad
            .points
            .iter()
            .map(|p| (distance(p.position, point.position), p.normal_radius_mm))
            .fold((f64::MAX, 0.0), |a, b| if b.0 < a.0 { b } else { a });
        assert!(nearest.0 > nearest.1 * 0.8, "{nearest:?}");
    }
}

#[test]
fn an_ulcer_is_a_crater_filled_with_contrast_and_irregular_edges_vary() {
    let mut ulcer = lesion(Segment::S7, 75);
    ulcer.morphology = Morphology::Ulcerated;
    let tree = build(vec![ulcer]);
    let craters = of(&tree, FeatureKind::Lumen);
    assert_eq!(craters.len(), 1);
    // くぼみは内腔と同じ時間に染まる(少しだけ遅れる)
    let point = craters[0].points[2];
    let (b, i) = point.anchor.unwrap();
    let anchor = tree.branches[b].points[i];
    assert!((point.arrival_ms - anchor.arrival_ms - 40.0).abs() < 1e-6);
    // くぼみの中心は、内腔の外(プラークの中)に出る
    assert!(distance(point.position, anchor.position) > anchor.radius_mm * 0.9);
    // 不整のふちは、滑らかな病変と太さが違い、同じ種なら同じ
    let mut irregular = lesion(Segment::S7, 75);
    irregular.morphology = Morphology::Irregular;
    let radii = |t: &CoronaryTree| -> Vec<f64> {
        branch(t, "LAD")
            .points
            .iter()
            .map(|p| p.radius_mm)
            .collect()
    };
    let smooth = radii(&build(vec![lesion(Segment::S7, 75)]));
    let rough = radii(&build(vec![irregular.clone()]));
    let differs = smooth
        .iter()
        .zip(&rough)
        .filter(|(a, b)| (*a - *b).abs() > 0.05)
        .count();
    assert!(differs >= 3, "{differs}");
    assert_eq!(rough, radii(&build(vec![irregular])));
}

#[test]
fn multiple_irregularities_preserve_the_specified_diameter_stenosis() {
    for severity in [50, 75, 90] {
        let mut irregular = lesion(Segment::S2, severity);
        irregular.morphology = Morphology::Multiple;
        // 造影の流量による遠位径の補正前に、病変自体の最小径を検査する。
        let mut tree = build(vec![]);
        sim_cath::anatomy::lesion::apply(&mut tree.branches, &[irregular], 4);
        let narrowest = branch(&tree, "RCA")
            .points
            .iter()
            .filter(|p| p.segment == Some(Segment::S2))
            .map(|p| p.radius_mm / p.normal_radius_mm)
            .fold(1.0, f64::min);
        assert!((100.0 * (1.0 - narrowest) - f64::from(severity)).abs() < 1e-6);
    }
}

#[test]
fn thrombus_grades_grow_and_stay_inside_the_lumen() {
    let length = |grade: u32| -> f64 {
        let mut l = lesion(Segment::S7, 50);
        l.thrombus = grade;
        let tree = build(vec![l]);
        let defects = of(&tree, FeatureKind::Defect);
        assert_eq!(defects.len(), 1, "grade {grade}");
        assert!(inside_lumen(&tree, defects[0]), "grade {grade}");
        // 2 以上は、流れ去った後も淡く残る
        assert_eq!(of(&tree, FeatureKind::Stain).len(), usize::from(grade >= 2));
        let points = &defects[0].points;
        distance(points[0].position, points.last().unwrap().position)
    };
    let (g2, g3, g4) = (length(2), length(3), length(4));
    assert!(g2 < g3 && g3 < g4, "{g2} {g3} {g4}");
    // 5 は閉塞。手前の造影剤が止まって残る
    let mut occlusion = lesion(Segment::S7, 100);
    occlusion.thrombus = 5;
    let tree = build(vec![occlusion]);
    assert!(
        branch(&tree, "LAD")
            .points
            .iter()
            .any(|p| p.radius_mm == 0.0)
    );
    let stagnant = of(&tree, FeatureKind::Stagnant);
    assert_eq!(stagnant.len(), 1);
    let points = &stagnant[0].points;
    assert!(points[0].level < 0.01);
    assert!(points.windows(2).all(|pair| pair[0].level < pair[1].level));
    assert!(points.last().unwrap().level < 0.5);
    assert!(
        branch(&tree, "LAD")
            .points
            .last()
            .unwrap()
            .arrival_ms
            .is_infinite()
    );
}

#[test]
fn nhlbi_dissections_add_flaps_false_lumens_and_persistent_stains() {
    let with = |kind: Dissection, severity: u32| {
        let mut l = lesion(Segment::S7, severity);
        l.dissection = Some(kind);
        build(vec![l])
    };
    let a = with(Dissection::NhlbiA, 50);
    assert_eq!(of(&a, FeatureKind::Defect).len(), 1);
    assert!(of(&a, FeatureKind::Stain).is_empty());
    assert!(inside_lumen(&a, of(&a, FeatureKind::Defect)[0]));
    // B: 二重の内腔。偽腔は少し遅れて染まり、真腔より少し長く残る
    let b = with(Dissection::NhlbiB, 50);
    let false_lumen = of(&b, FeatureKind::Stain);
    assert_eq!(false_lumen.len(), 1);
    assert!((300.0..1000.0).contains(&false_lumen[0].washout_ms));
    // C: 内腔の外の帽子状の染まりが、流れ去った後も残る(2〜3 拍)
    let c = with(Dissection::NhlbiC, 50);
    let cap = of(&c, FeatureKind::Stain);
    assert_eq!(cap.len(), 1);
    assert!(cap[0].washout_ms >= 1500.0);
    // D: らせん。欠損と染まりが軸のまわりを回る
    let d = with(Dissection::NhlbiD, 50);
    assert_eq!(of(&d, FeatureKind::Defect).len(), 1);
    assert_eq!(of(&d, FeatureKind::Stain).len(), 1);
    // F: 閉塞
    let f = with(Dissection::NhlbiF, 100);
    assert!(
        branch(&f, "LAD")
            .points
            .last()
            .unwrap()
            .arrival_ms
            .is_infinite()
    );
    assert_eq!(of(&f, FeatureKind::Stagnant).len(), 1);
}

#[test]
fn scad_type_2_is_long_and_smooth_and_type_2b_reaches_the_tip() {
    let narrowed = |kind: Dissection| -> (f64, bool) {
        let mut l = lesion(Segment::S7, 75);
        l.dissection = Some(kind);
        l.length_dmm = 60;
        let tree = build(vec![l]);
        let lad = branch(&tree, "LAD");
        let thin: Vec<&_> = lad
            .points
            .iter()
            .filter(|p| p.radius_mm < p.normal_radius_mm * 0.7)
            .collect();
        let span = thin.last().unwrap().from_ostium_mm - thin[0].from_ostium_mm;
        let tip = lad.points.last().unwrap();
        (span, tip.radius_mm < tip.normal_radius_mm * 0.5)
    };
    let (long, tip_a) = narrowed(Dissection::Scad2a);
    assert!(long > 20.0 && !tip_a, "{long}");
    let (_, tip_b) = narrowed(Dissection::Scad2b);
    assert!(tip_b);
    let (focal, _) = narrowed(Dissection::Scad3);
    assert!(focal < 20.0, "{focal}");
}

fn lad_cto(bridging: u32, collaterals: Vec<Collateral>) -> Lesion {
    let mut l = lesion(Segment::S7, 100);
    l.kind = LesionKind::Cto;
    l.length_dmm = 150;
    l.cto = Some(Cto {
        stump: Stump::Tapered,
        calcification: Calcification::Mild,
        bend_gt45: false,
        bridging,
        collaterals,
    });
    l
}

#[test]
fn bridging_collaterals_fill_the_distal_vessel_late_and_faint() {
    let tree = build(vec![lad_cto(3, vec![])]);
    let channels = of(&tree, FeatureKind::Lumen);
    assert_eq!(channels.len(), 3);
    let lad = branch(&tree, "LAD");
    let tip = lad.points.last().unwrap();
    // 閉塞の先は、細く(0.65〜0.8 倍)、遅く淡く順行性に染まる
    assert!((tip.radius_mm / tip.normal_radius_mm - DISTAL_CALIBER).abs() < 1e-6);
    assert!(tip.arrival_ms.is_finite());
    assert!(tip.arrival_ms > 1200.0, "{}", tip.arrival_ms);
    assert!(tip.density < 0.5);
    // 石灰化は CTO の指定から
    assert!(!of(&tree, FeatureKind::Calcium).is_empty());
}

#[test]
fn contralateral_septal_collaterals_fill_the_lad_retrogradely_from_the_rca() {
    let septal = |cc: u32, rentrop: u32| Collateral {
        kind: CollateralKind::Septal,
        donor: Segment::S4Pd,
        recipient: Segment::S8,
        werner_cc: cc,
        rentrop,
    };
    let tree = build(vec![lad_cto(0, vec![septal(2, 3)])]);
    let channel = of(&tree, FeatureKind::Lumen);
    assert_eq!(channel.len(), 1);
    assert_eq!(channel[0].vessel, Vessel::Rca);
    let lad = branch(&tree, "LAD");
    // 左の造影では先は染まらない。右の造影で、供血側より 0.7 秒以上遅れて染まる
    let donor = channel[0].points[0].arrival_ms;
    let filled: Vec<_> = lad
        .points
        .iter()
        .filter(|p| p.cross_arrival_ms.is_finite())
        .collect();
    assert!(filled.len() > 10);
    assert!(lad.points.last().unwrap().arrival_ms.is_infinite());
    for p in &filled {
        assert!(p.cross_arrival_ms >= donor + 700.0 - 1e-6);
        assert!(
            (0.2..=0.5 + 1e-9).contains(&p.cross_density),
            "{}",
            p.cross_density
        );
    }
    // 逆行性に、閉塞の先の端(遠位の断端)まで届く
    let center = lad.points.iter().position(|p| p.radius_mm == 0.0).unwrap();
    assert!(
        filled
            .iter()
            .any(|p| p.from_ostium_mm < lad.points[center].from_ostium_mm + 10.0)
    );
    // Rentrop 2 は本幹の一部だけ。CC 1 は細く遅い
    let partial = build(vec![lad_cto(0, vec![septal(1, 2)])]);
    let count = |t: &CoronaryTree| {
        t.branches
            .iter()
            .flat_map(|b| b.points.iter())
            .filter(|p| p.cross_arrival_ms.is_finite())
            .count()
    };
    assert!(count(&partial) < count(&tree));
    let thin = of(&partial, FeatureKind::Lumen)[0];
    assert!(thin.points[0].radius_mm < channel[0].points[0].radius_mm);
}

#[test]
fn epicardial_collaterals_wind_more_than_septal_ones() {
    let make = |kind: CollateralKind| {
        let tree = build(vec![lad_cto(
            0,
            vec![Collateral {
                kind,
                donor: Segment::S4Pd,
                recipient: Segment::S8,
                werner_cc: 1,
                rentrop: 3,
            }],
        )]);
        let points: Vec<Vec3> = of(&tree, FeatureKind::Lumen)[0]
            .points
            .iter()
            .map(|p| p.position)
            .collect();
        let path: f64 = points.windows(2).map(|w| distance(w[0], w[1])).sum();
        path / distance(points[0], *points.last().unwrap())
    };
    let (septal, epicardial) = (
        make(CollateralKind::Septal),
        make(CollateralKind::Epicardial),
    );
    assert!(septal < 1.2, "{septal}");
    assert!(epicardial > septal * 1.3, "{epicardial} {septal}");
}
