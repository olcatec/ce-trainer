//! 細い枝(小枝)のテスト

use sim_cath::anatomy::{CoronaryTree, HeartPose, TreeSpec};
use sim_cath::case::{Calcification, Lesion, LesionKind, Morphology, VesselSizes};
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

fn twigs(tree: &CoronaryTree) -> Vec<&sim_cath::anatomy::TreeBranch> {
    tree.branches.iter().filter(|b| b.name == "twig").collect()
}

#[test]
fn small_branches_leave_room_for_existing_vessels_outside_the_junction() {
    for seed in [3, 13, 43] {
        let tree = build(100, seed, vec![]);
        for (b, twig) in tree.branches.iter().enumerate() {
            if !matches!(
                twig.name,
                "twig"
                    | "twig2"
                    | "septal-twig"
                    | "posterior-septal"
                    | "AM"
                    | "RV"
                    | "PRDA"
                    | "CI"
                    | "RI"
                    | "RP"
                    | "RPL3"
            ) {
                continue;
            }
            let (parent, origin) = twig.parent.unwrap();
            assert!(parent < b && twig.points.len() >= 5);
            for (i, p) in twig.points.iter().enumerate() {
                assert_eq!(p.radius_mm, p.normal_radius_mm);
                for (other, branch) in tree.branches[..b].iter().enumerate() {
                    for (j, q) in branch.points.iter().enumerate() {
                        if parent == other && i < 5 && j.abs_diff(origin) <= 7 {
                            continue;
                        }
                        let gap = distance(p.position, q.position) - p.radius_mm - q.radius_mm;
                        assert!(gap >= 1.49, "{seed}: {b}/{i} -> {other}/{j}, {gap} mm");
                    }
                }
            }
        }
    }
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
fn surface_twigs_keep_even_steps_and_include_both_arcs_and_straighter_paths() {
    let (mut straight, mut curved) = (0, 0);
    for seed in 1..=16 {
        let tree = build(90, seed, vec![]);
        for branch in twigs(&tree) {
            let points = &branch.points;
            let mut arc = 0.0;
            for pair in points.windows(2) {
                let step = distance(pair[0].position, pair[1].position);
                assert!((0.75..1.35).contains(&step), "種 {seed}, {step} mm");
                arc += step;
            }
            if arc < 15.0 {
                continue;
            }
            let chord = distance(points[0].position, points.last().unwrap().position);
            if arc < 1.02 * chord {
                straight += 1;
            }
            if arc > 1.055 * chord {
                curved += 1;
            }
        }
    }
    assert!(straight > 10 && curved > 10, "{straight} / {curved}");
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

fn severe_lesion() -> Lesion {
    Lesion {
        segment: Segment::S7,
        kind: LesionKind::Stenosis,
        position_pct: 50,
        severity_pct: 99,
        length_dmm: 80,
        eccentricity_pct: 0,
        cto: None,
        morphology: Morphology::Smooth,
        calcification: Calcification::None,
        thrombus: 0,
        dissection: None,
    }
}

#[test]
fn reference_preserves_geometry_and_protects_across_the_segment_boundary() {
    let mut lesion = severe_lesion();
    lesion.position_pct = 100;
    lesion.eccentricity_pct = 90;
    let plain = build(60, 3, vec![]);
    assert!(plain.branch_reference.is_empty());
    assert!(
        build(0, 3, vec![lesion.clone()])
            .branch_reference
            .is_empty()
    );
    let placed = build(60, 3, vec![lesion]);
    let lad = &plain.branches[0].points;
    let center = lad
        .iter()
        .rposition(|p| p.segment == Some(Segment::S7))
        .unwrap();
    assert_eq!(lad[center + 1].segment, Some(Segment::S8));
    for (i, p) in lad.iter().enumerate() {
        let [x, y, z, radius, protected] = placed.branch_reference[i];
        assert_eq!([x, y, z], p.position.map(|v| v as f32));
        assert_eq!(radius, p.radius_mm as f32);
        // 長さ 8 mm の半分 + 前後各 3 mm。
        let distance = (p.from_ostium_mm - lad[center].from_ostium_mm).abs();
        assert_eq!(protected == 1.0, distance <= 7.0);
    }
    assert!(
        placed.branch_reference[lad.len()..]
            .iter()
            .all(|p| p[4] == 0.0)
    );
}

#[test]
fn twigs_beyond_a_severe_lesion_fill_late() {
    let lesion = severe_lesion();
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

#[test]
fn second_level_and_septal_twigs_are_thinner_and_fill_after_their_parent() {
    let tree = build(60, 3, vec![]);
    let named = |name: &str| -> Vec<&sim_cath::anatomy::TreeBranch> {
        tree.branches.iter().filter(|b| b.name == name).collect()
    };
    let second = named("twig2");
    let septal = named("septal-twig");
    assert!(second.len() >= 5, "2 段目 {}", second.len());
    assert!(septal.len() >= 3, "中隔枝の小枝 {}", septal.len());
    for (list, parent_name, max_radius) in [(&second, "twig", 0.3), (&septal, "S", 0.35)] {
        for twig in list.iter() {
            let (p, i) = twig.parent.expect("親");
            let parent = &tree.branches[p];
            assert!(parent.name.starts_with(parent_name), "{}", parent.name);
            assert!(twig.points[0].radius_mm <= max_radius + 1e-9);
            assert!(twig.points[0].radius_mm <= parent.points[i].radius_mm + 1e-9);
            assert!(
                distance(twig.points[0].position, parent.points[i].position)
                    <= parent.points[i].radius_mm
            );
            for pair in twig.points.windows(2) {
                assert!(distance(pair[0].position, pair[1].position) < 2.5);
            }
            assert!(twig.points[0].arrival_ms >= parent.points[i].arrival_ms);
        }
    }
}
