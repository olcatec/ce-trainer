//! 冠静脈(静脈相)のテスト

use sim_cath::anatomy::veins::{Vein, coronary_veins};
use sim_cath::anatomy::{CoronaryTree, HeartPose, TreeSpec};
use sim_cath::case::VesselSizes;
use sim_cath::geom::{Vec3, distance};
use sim_cath::segment::Dominance;

/// 仮の場面の入口部(コアのテストの大動脈と同じ値)
const OSTIA: [Vec3; 2] = [[-6.08, 1.63, 34.38], [-24.47, -19.41, 25.48]];

fn build(dominance: Dominance) -> (CoronaryTree, Vec<Vein>) {
    let spec = TreeSpec {
        dominance,
        size_pct: VesselSizes {
            lad: 100,
            lcx: 100,
            rca: 100,
        },
        tortuosity_pct: 35,
        variation_pct: 0,
        seed: 1,
        lesions: vec![],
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
    let tree = CoronaryTree::build(&spec, OSTIA);
    let veins = coronary_veins(&tree);
    (tree, veins)
}

fn find<'a>(veins: &'a [Vein], name: &str) -> Vec<&'a Vein> {
    veins.iter().filter(|v| v.name == name).collect()
}

/// 動脈の点までのいちばん近い距離
fn to_artery(tree: &CoronaryTree, p: Vec3) -> f64 {
    tree.branches
        .iter()
        .flat_map(|b| b.points.iter())
        .map(|q| distance(p, q.position))
        .fold(f64::INFINITY, f64::min)
}

#[test]
fn the_great_cardiac_vein_drains_the_left_and_the_middle_vein_follows_the_pda() {
    let (_, right) = build(Dominance::Right);
    assert_eq!(find(&right, "AIV-GCV-CS")[0].drains, [true, false]);
    assert_eq!(find(&right, "MCV")[0].drains, [false, true]);
    // 右心房へは、左右どちらの造影でも抜ける
    assert_eq!(find(&right, "RA").len(), 2);
    let (_, left) = build(Dominance::Left);
    assert_eq!(find(&left, "MCV")[0].drains, [true, false]);
    assert_eq!(find(&left, "RA").len(), 1);
}

#[test]
fn the_veins_run_beside_the_arteries_and_widen_toward_the_sinus() {
    for dominance in [Dominance::Right, Dominance::Balanced, Dominance::Left] {
        let (tree, veins) = build(dominance);
        let main = find(&veins, "AIV-GCV-CS")[0];
        let n = main.points.len();
        assert!(n > 60, "{dominance:?}: {n} 点");
        // 前室間静脈と大心静脈(前の 6 割)は、動脈のすぐ横(2〜12 mm)
        for p in &main.points[..n * 6 / 10] {
            let d = to_artery(&tree, p.position);
            assert!(d < 12.0, "{dominance:?}: 動脈から {d:.1} mm");
        }
        // 太さは口へ向かって増え、口は 4〜5 mm(径 8〜10 mm)
        assert!(main.points[0].radius_mm < 1.5);
        let ostium = main.points[n - 1];
        assert!((4.0..=5.0).contains(&ostium.radius_mm));
        // 静脈の中を進む時間は増え続け、口まで 2〜5 秒
        assert!(
            main.points
                .windows(2)
                .all(|w| w[1].delay_ms > w[0].delay_ms)
        );
        assert!(
            (2000.0..5000.0).contains(&ostium.delay_ms),
            "{}",
            ostium.delay_ms
        );
        // 中心静脈も同じ口へ
        let mcv = find(&veins, "MCV")[0];
        let end = mcv.points.last().unwrap().position;
        assert!(distance(end, ostium.position) < 3.0);
        // 右心房の流れは口から始まり、太い
        for ra in find(&veins, "RA") {
            assert!(distance(ra.points[0].position, ostium.position) < 1e-6);
            assert!(ra.points.last().unwrap().radius_mm > 10.0);
        }
    }
}
