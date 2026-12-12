//! 細い枝(小枝)のテスト

use sim_cath::anatomy::{CoronaryTree, HeartPose, TreeSpec};
use sim_cath::case::{Lesion, LesionKind, VesselSizes};
use sim_cath::geom::{Vec3, distance};
use sim_cath::segment::{Dominance, Segment};

const OSTIA: [Vec3; 2] = [[-6.08, 1.63, 34.38], [-24.47, -19.41, 25.48]];

fn build(twigs_pct: u32, seed: u64, lesions: Vec<Lesion>) -> CoronaryTree {
    let spec = TreeSpec {
        dominance: Dominance::Right,
        size_pct: VesselSizes {
            lad: 100,
            lcx: 100,
            rca: 100,
        },
        tortuosity_pct: 30,
        variation_pct: 0,
        seed,
        lesions,
        twigs_pct,
        heart: HeartPose::default(),
    };
    CoronaryTree::build(&spec, OSTIA)
}

fn twigs(tree: &CoronaryTree) -> Vec<&sim_cath::anatomy::TreeBranch> {
    tree.branches.iter().filter(|b| b.name == "twig").collect()
}

#[test]
fn twigs_grow_from_epicardial_vessels_and_stay_thin() {
    let tree = build(60, 3, vec![]);
    let list = twigs(&tree);
    assert!(list.len() >= 25, "小枝 {}", list.len());
    for twig in &list {
        let (p, i) = twig.parent.expect("親");
        let parent = &tree.branches[p];
        // 左主幹部・中隔枝・小枝からは出さない
        assert_ne!(parent.name, "twig");
        assert!(
            !(parent.name.starts_with('S') && parent.name.len() == 2),
            "{}",
            parent.name
        );
        assert_ne!(parent.points[i].segment, Some(Segment::S5));
        // 親の壁の内側から始まり、細く、先へ細くなる。番号は無い
        assert!(
            distance(twig.points[0].position, parent.points[i].position)
                <= parent.points[i].radius_mm
        );
        assert!(twig.points[0].radius_mm <= 0.5 + 1e-9);
        assert!(twig.points.last().unwrap().radius_mm < twig.points[0].radius_mm);
        assert!(twig.points.iter().all(|p| p.segment.is_none()));
        for pair in twig.points.windows(2) {
            assert!(distance(pair[0].position, pair[1].position) < 2.5);
        }
        // 長さは 4〜45 mm
        let length = twig.points.len() as f64;
        assert!((4.0..=46.0).contains(&length), "{length}");
        // 造影剤は親より後に届く
        assert!(twig.points[0].arrival_ms >= parent.points[i].arrival_ms);
    }
}

#[test]
fn the_amount_and_seed_control_the_twigs() {
    assert!(twigs(&build(0, 3, vec![])).is_empty());
    let few = twigs(&build(30, 3, vec![])).len();
    let many = twigs(&build(100, 3, vec![])).len();
    assert!(many > few);
    let a = build(60, 3, vec![]);
    let b = build(60, 3, vec![]);
    assert_eq!(twigs(&a).len(), twigs(&b).len());
    let tip = |t: &CoronaryTree| twigs(t)[0].points.last().unwrap().position;
    assert_eq!(tip(&a), tip(&b));
    assert!(distance(tip(&a), tip(&build(60, 4, vec![]))) > 1e-6);
}

#[test]
fn twigs_beyond_a_severe_lesion_fill_late() {
    let lesion = Lesion {
        segment: Segment::S7,
        kind: LesionKind::Stenosis,
        position_pct: 50,
        severity_pct: 99,
        length_dmm: 80,
        eccentricity_pct: 0,
        cto: None,
    };
    let normal = build(60, 3, vec![]);
    let severe = build(60, 3, vec![lesion]);
    let late = |tree: &CoronaryTree| {
        twigs(tree)
            .iter()
            .filter(|t| t.parent.map(|p| p.0) == Some(0))
            .map(|t| t.points.last().unwrap().arrival_ms)
            .fold(0.0, f64::max)
    };
    assert!(late(&severe) > late(&normal) * 1.5);
    // 小枝を足しても、主な枝の届くまでの時間は変わらない(前下行枝の終わりは 0.7 秒)
    let lad_end = normal.branches[0].points.last().unwrap().arrival_ms;
    assert!((lad_end - 700.0).abs() < 1e-6);
}
