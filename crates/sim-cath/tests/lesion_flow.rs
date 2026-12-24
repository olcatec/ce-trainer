//! 病変と、造影剤が届くまでの時間のテスト

use sim_cath::anatomy::flow::LAD_TRANSIT_MS;
use sim_cath::anatomy::lesion::{flow_fraction, transit_fraction};
use sim_cath::anatomy::{CoronaryTree, HeartPose, TreeBranch, TreeSpec};
use sim_cath::case::{Calcification, Cto, Lesion, LesionKind, Morphology, Stump, VesselSizes};
use sim_cath::geom::{Vec3, distance};
use sim_cath::segment::{Dominance, Segment};

const OSTIA: [Vec3; 2] = [[-6.08, 1.63, 34.38], [-24.47, -19.41, 25.48]];

fn stenosis(segment: Segment, severity_pct: u32) -> Lesion {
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

fn end_arrival(tree: &CoronaryTree, name: &str) -> f64 {
    branch(tree, name).points.last().unwrap().arrival_ms
}

#[test]
fn without_lesions_contrast_reaches_the_end_of_the_lad_in_0_7_seconds() {
    let tree = build(vec![]);
    assert!((end_arrival(&tree, "LAD") - LAD_TRANSIT_MS).abs() < 1e-6);
    // 右冠動脈は同じくらいの時間で終わりまで届く。右優位の回旋枝は短い(約 6 cm)ので早い
    let rca = end_arrival(&tree, "RCA");
    assert!((350.0..1200.0).contains(&rca), "RCA {rca}");
    let lcx = end_arrival(&tree, "LCx");
    assert!((150.0..900.0).contains(&lcx), "LCx {lcx}");
    // 入口部から先へ行くほど遅く、濃さはどこも 1
    for b in &tree.branches {
        for pair in b.points.windows(2) {
            assert!(pair[1].arrival_ms >= pair[0].arrival_ms, "{}", b.name);
        }
        assert!(b.points.iter().all(|p| (p.density - 1.0).abs() < 1e-9));
    }
    // 側枝は、親のつながる点の時間から始まる
    let d1 = branch(&tree, "D1");
    let (p, i) = d1.parent.expect("親");
    assert!(d1.points[0].arrival_ms >= tree.branches[p].points[i].arrival_ms);
}

#[test]
fn the_flow_through_a_stenosis_follows_its_severity() {
    assert_eq!(flow_fraction(50), 1.0);
    assert!(flow_fraction(75) > 0.9);
    assert!((0.6..0.9).contains(&flow_fraction(90)));
    assert!((0.1..0.4).contains(&flow_fraction(99)));
    assert_eq!(flow_fraction(100), 0.0);
}

#[test]
fn a_lesion_narrows_the_lumen_by_its_severity() {
    let normal = build(vec![]);
    let tree = build(vec![stenosis(Segment::S7, 90)]);
    let lad = branch(&tree, "LAD");
    let narrowest = lad
        .points
        .iter()
        .filter(|p| p.segment == Some(Segment::S7))
        .map(|p| p.radius_mm / p.normal_radius_mm)
        .fold(f64::MAX, f64::min);
    assert!((narrowest - 0.1).abs() < 0.02, "{narrowest}");
    // 病変の外(#6・#8 の遠く)は細くならない
    let before = lad
        .points
        .iter()
        .find(|p| p.segment == Some(Segment::S6))
        .unwrap();
    assert!((before.radius_mm - before.normal_radius_mm).abs() < 1e-9);
    // 位置は変わらない(同心)。ほかの枝はそのまま
    assert_eq!(
        branch(&normal, "RCA").points.len(),
        branch(&tree, "RCA").points.len()
    );
    for (a, b) in branch(&normal, "LAD").points.iter().zip(&lad.points) {
        assert!(distance(a.position, b.position) < 1e-9);
    }
}

#[test]
fn a_stenosis_waxes_and_wanes_and_is_tightest_at_one_point() {
    // 一様な管ではなく、狭まりが強まったり弱まったりして、一番狭い 1 か所が狭窄度になる(QCA の最小内腔径)
    let mut l = stenosis(Segment::S7, 75);
    l.length_dmm = 150;
    let tree = build(vec![l]);
    let narrowing: Vec<f64> = branch(&tree, "LAD")
        .points
        .iter()
        .map(|p| 1.0 - p.radius_mm / p.normal_radius_mm)
        .filter(|&d| d > 0.005)
        .collect();
    let tightest = narrowing.iter().copied().fold(0.0, f64::max);
    assert!((tightest - 0.75).abs() < 0.01, "{tightest}");
    // 狭窄度に近い所は短い(長い平らな狭窄にならない)
    let near_peak = narrowing.iter().filter(|&&d| d > 0.7).count();
    assert!(near_peak <= 3, "{near_peak}: {narrowing:?}");
    // 一度弱まって、また強まる所がある(弱まった所から 10 % 以上戻る)
    let mut lowest = f64::MAX;
    let mut rise: f64 = 0.0;
    for &d in &narrowing[narrowing.iter().position(|&d| d == tightest).unwrap()..] {
        lowest = lowest.min(d);
        rise = rise.max(d - lowest);
    }
    let mut lowest = f64::MAX;
    for &d in narrowing[..=narrowing.iter().position(|&d| d == tightest).unwrap()]
        .iter()
        .rev()
    {
        lowest = lowest.min(d);
        rise = rise.max(d - lowest);
    }
    assert!(rise > 0.1, "{narrowing:?}");
}

#[test]
fn an_eccentric_lesion_shifts_the_lumen_to_one_side() {
    let normal = build(vec![]);
    let mut lesion = stenosis(Segment::S2, 75);
    lesion.eccentricity_pct = 100;
    let tree = build(vec![lesion]);
    let moved = branch(&normal, "RCA")
        .points
        .iter()
        .zip(&branch(&tree, "RCA").points)
        .map(|(a, b)| distance(a.position, b.position))
        .fold(0.0, f64::max);
    // 75 % の偏心: 内腔の中心は (r − 0.25 r) だけ片側へ。右冠動脈の #2 の半径は約 1.7 mm
    assert!((0.8..1.6).contains(&moved), "{moved}");
}

#[test]
fn severe_stenosis_delays_and_dilutes_the_distal_vessel_but_not_proximal_branches() {
    let normal = build(vec![]);
    let mild = build(vec![stenosis(Segment::S7, 75)]);
    let severe = build(vec![stenosis(Segment::S7, 99)]);
    // 75 % では、ほとんど遅れない。99 % では、前下行枝の終わりが大きく遅れ、薄い
    assert!(end_arrival(&mild, "LAD") < LAD_TRANSIT_MS * 1.05);
    assert!(end_arrival(&severe, "LAD") > LAD_TRANSIT_MS * 1.8);
    assert!(branch(&severe, "LAD").points.last().unwrap().density < 0.9);
    // 病変より近位から出る枝は変わらず、先から出る枝は遅れる(どちらかは、つながる点で決まる)
    let lad = branch(&severe, "LAD");
    let center = lad
        .points
        .iter()
        .enumerate()
        .filter(|(_, p)| p.radius_mm < p.normal_radius_mm * 0.05)
        .map(|(i, _)| i)
        .next()
        .expect("病変の点");
    let mut delayed = 0;
    for b in severe
        .branches
        .iter()
        .filter(|b| b.parent.map(|p| p.0) == Some(0))
    {
        let (a, s) = (end_arrival(&normal, b.name), end_arrival(&severe, b.name));
        if b.parent.unwrap().1 < center {
            assert!((a - s).abs() < 1e-6, "{}: {a} → {s}", b.name);
        } else {
            assert!(s > a * 1.5, "{}: {a} → {s}", b.name);
            delayed += 1;
        }
    }
    assert!(delayed >= 1);
    assert!((end_arrival(&normal, "LCx") - end_arrival(&severe, "LCx")).abs() < 1e-6);
}

#[test]
fn severe_stenoses_fill_the_distal_vessel_late_faint_and_thin() {
    // 前下行枝の近位(#6)の病変で、前下行枝の終わりに届くまで(補正 TIMI フレームカウント ÷ 30 fps)
    let at = |severity: u32| build(vec![stenosis(Segment::S6, severity)]);
    let (mild, severe, subtotal) = (at(75), at(90), at(99));
    assert!(
        end_arrival(&mild, "LAD") < 760.0,
        "{}",
        end_arrival(&mild, "LAD")
    );
    // 90 %: 約 1.0〜1.4 秒(Ozdemir 2003 のステント前 35 コマ)。99 %: TIMI 2 の 1.8 秒以上(Gibson 1996)
    let late = end_arrival(&severe, "LAD");
    assert!((1000.0..1400.0).contains(&late), "{late}");
    let later = end_arrival(&subtotal, "LAD");
    assert!(later > 1800.0, "{later}");
    // 先は薄く(90 % でわずか・99 % で半分ほど)、99 % では細く写る
    let tip = |t: &CoronaryTree| *branch(t, "LAD").points.last().unwrap();
    assert!(
        (0.8..0.95).contains(&tip(&severe).density),
        "{}",
        tip(&severe).density
    );
    assert!(
        (0.4..0.6).contains(&tip(&subtotal).density),
        "{}",
        tip(&subtotal).density
    );
    let thin = tip(&subtotal).radius_mm / tip(&subtotal).normal_radius_mm;
    assert!((0.85..0.92).contains(&thin), "{thin}");
    assert_eq!(tip(&mild).density, 1.0);
    // 壁運動に使う安静時の血流は、造影剤の遅れとは別(90 % は保たれる)
    assert!((tip(&severe).flow_fraction - flow_fraction(90)).abs() < 1e-9);
    assert!(transit_fraction(90) < flow_fraction(90));
}

#[test]
fn an_occlusion_stops_antegrade_filling() {
    let mut cto = stenosis(Segment::S2, 100);
    cto.kind = LesionKind::Cto;
    cto.cto = Some(Cto {
        stump: Stump::Tapered,
        calcification: Calcification::Mild,
        bend_gt45: false,
        bridging: 0,
        collaterals: vec![],
    });
    let tree = build(vec![cto]);
    let rca = branch(&tree, "RCA");
    assert!(rca.points.iter().any(|p| p.radius_mm == 0.0));
    assert!(rca.points.last().unwrap().arrival_ms.is_infinite());
    assert!(rca.points[0].arrival_ms.is_finite());
    // 先の枝(後下行枝)にも届かない
    assert!(end_arrival(&tree, "RD").is_infinite());
    // 左冠動脈は変わらない
    assert!((end_arrival(&tree, "LAD") - LAD_TRANSIT_MS).abs() < 1e-6);
}

#[test]
fn a_lesion_in_a_branch_segment_goes_into_that_branch() {
    let tree = build(vec![stenosis(Segment::S9, 90)]);
    let d1 = branch(&tree, "D1");
    assert!(
        d1.points
            .iter()
            .any(|p| p.radius_mm < p.normal_radius_mm * 0.5)
    );
    assert!(
        branch(&tree, "LAD")
            .points
            .iter()
            .all(|p| p.radius_mm == p.normal_radius_mm)
    );
}

#[test]
fn severe_proximal_lesions_accept_less_of_the_injection() {
    let accept = |lesions: Vec<Lesion>| build(lesions).acceptance;
    // 病変が無ければ、左右とも全部受け入れる
    assert_eq!(accept(vec![]), [1.0, 1.0]);
    // 75 % 以下はほとんど変わらない(注入の勢いは止まらない)
    let mild = accept(vec![stenosis(Segment::S6, 75)]);
    assert!(mild[0] > 0.97, "{mild:?}");
    // 同じ 90 % でも、近位ほど受け入れられない。反対側は変わらない
    let s6 = accept(vec![stenosis(Segment::S6, 90)]);
    let s8 = accept(vec![stenosis(Segment::S8, 90)]);
    assert!(s6[0] < s8[0] && s8[0] < 1.0, "#6 {s6:?} #8 {s8:?}");
    assert_eq!(s6[1], 1.0);
    // 99 % は 90 % より少なく、閉塞はさらに少ない。右の近位の閉塞では、ほとんど受け入れない
    let s6_99 = accept(vec![stenosis(Segment::S6, 99)]);
    assert!(s6_99[0] < s6[0], "{s6_99:?} {s6:?}");
    let rca = accept(vec![stenosis(Segment::S1, 100)]);
    assert!(rca[1] < 0.25 && rca[0] == 1.0, "{rca:?}");
    // 左主幹部の 99 % は、左全体が受け入れられない
    let lm = accept(vec![stenosis(Segment::S5, 99)]);
    assert!(lm[0] < 0.3, "{lm:?}");
    eprintln!(
        "#6 75 {mild:?} / #6 90 {s6:?} / #8 90 {s8:?} / #6 99 {s6_99:?} / #1 100 {rca:?} / #5 99 {lm:?}"
    );
}
