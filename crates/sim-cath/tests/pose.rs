//! 心臓の大きさと傾き(症例ごとの姿勢)のテスト

use sim_cath::anatomy::pose::STANDARD_SCALE;
use sim_cath::anatomy::{CoronaryTree, HeartPose, TreeSpec, pose_aorta};
use sim_cath::aorta::{Aorta, AortaSpec};
use sim_cath::case::VesselSizes;
use sim_cath::geom::{Vec3, distance, sub};
use sim_cath::segment::{Dominance, Vessel};

fn base_spec() -> AortaSpec {
    serde_json::from_str(include_str!("fixtures/aorta.json")).expect("大動脈の指定を読める")
}

fn pose(size_pct: u32, frontal_ddeg: i32, axial_ddeg: i32, roll_ddeg: i32) -> HeartPose {
    HeartPose {
        size_pct,
        frontal_ddeg,
        axial_ddeg,
        roll_ddeg,
    }
}

/// 姿勢を当てた大動脈の入口部から、同じ姿勢の木を作る
fn tree(heart: HeartPose) -> CoronaryTree {
    let aorta = Aorta::new(pose_aorta(&base_spec(), &heart).expect("姿勢を当てられる"))
        .expect("大動脈を作れる");
    let spec = TreeSpec {
        dominance: Dominance::Right,
        size_pct: VesselSizes {
            lad: 100,
            lcx: 100,
            rca: 100,
        },
        tortuosity_pct: 0,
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
        heart,
    };
    let ostia = [
        aorta.ostium(Vessel::Lca).position,
        aorta.ostium(Vessel::Rca).position,
    ];
    CoronaryTree::build(&spec, ostia)
}

fn point(tree: &CoronaryTree, name: &str, fraction: f64) -> Vec3 {
    let branch = tree.branches.iter().find(|b| b.name == name).expect("枝");
    let index = ((branch.points.len() - 1) as f64 * fraction) as usize;
    branch.points[index].position
}

#[test]
fn the_standard_heart_is_smaller_than_the_paper_average() {
    assert_eq!(HeartPose::default().scale(), STANDARD_SCALE);
    let spec = base_spec();
    let posed = pose_aorta(&spec, &HeartPose::default()).expect("姿勢");
    // 心臓の下面を基点に小さくするので、基部が下がる。弓から先は同じ
    assert!(posed.annulus[2] < spec.annulus[2]);
    assert_eq!(
        posed.centerline[spec.arch_start..],
        spec.centerline[spec.arch_start..]
    );
    // 省いたときと、100 %・0 度を書いたときは同じ
    let a = tree(HeartPose::default());
    let b = tree(pose(100, 0, 0, 0));
    assert_eq!(point(&a, "LAD", 1.0), point(&b, "LAD", 1.0));
}

#[test]
fn size_scales_the_tree_and_keeps_the_arch() {
    let spec = base_spec();
    let posed = pose_aorta(&spec, &pose(140, 0, 0, 0)).expect("姿勢");
    // 弓から先は胸郭に固定
    assert_eq!(
        posed.centerline[spec.arch_start..],
        spec.centerline[spec.arch_start..]
    );
    // 心臓の下面を基点にするので、大きいと基部が上がる
    assert!(posed.annulus[2] > spec.annulus[2]);
    let span = |t: &CoronaryTree| distance(point(t, "LAD", 0.0), point(t, "LAD", 1.0));
    let ratio = span(&tree(pose(140, 0, 0, 0))) / span(&tree(HeartPose::default()));
    assert!((ratio - 1.4).abs() < 0.03, "{ratio}");
}

#[test]
fn frontal_tilt_raises_the_apex() {
    let apex = |t: &CoronaryTree| t.heart.frame.apex;
    let standard = apex(&tree(HeartPose::default()));
    assert!(apex(&tree(pose(100, 200, 0, 0)))[2] > standard[2] + 10.0);
    assert!(apex(&tree(pose(100, -200, 0, 0)))[2] < standard[2] - 10.0);
}

#[test]
fn axial_turn_moves_the_apex_left_and_back() {
    let apex = |t: &CoronaryTree| t.heart.frame.apex;
    let moved = sub(
        apex(&tree(pose(100, 0, 200, 0))),
        apex(&tree(HeartPose::default())),
    );
    assert!(moved[0] > 5.0 && moved[1] > 5.0, "{moved:?}");
}

#[test]
fn clockwise_roll_turns_the_lad_to_the_left() {
    let standard = tree(HeartPose::default());
    let rolled = tree(pose(100, 0, 0, 200));
    let lad = sub(point(&rolled, "LAD", 0.5), point(&standard, "LAD", 0.5));
    let apex = distance(rolled.heart.frame.apex, standard.heart.frame.apex);
    assert!(lad[0] > 5.0, "{lad:?}");
    assert!(apex < lad[0], "{apex}");
}
