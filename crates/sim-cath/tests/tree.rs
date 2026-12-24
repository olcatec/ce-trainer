//! 冠動脈の木(論文の計測値から作る)のテスト

use std::collections::BTreeSet;

use sim_cath::anatomy::pose::STANDARD_SCALE;
use sim_cath::anatomy::tables::{main_rows, polar_to_patient};
use sim_cath::anatomy::{CoronaryTree, HeartPose, TreeSpec};
use sim_cath::case::VesselSizes;
use sim_cath::geom::{Vec3, add, distance, dot, scale, sub, unit_or};
use sim_cath::segment::{Dominance, Segment, Vessel};

/// 仮の場面の入口部(コアのテストの大動脈と同じ値)
const OSTIA: [Vec3; 2] = [[-6.08, 1.63, 34.38], [-24.47, -19.41, 25.48]];

fn spec(dominance: Dominance) -> TreeSpec {
    TreeSpec {
        dominance,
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
        heart: HeartPose::default(),
    }
}

fn build(dominance: Dominance) -> CoronaryTree {
    CoronaryTree::build(&spec(dominance), OSTIA)
}

const DOMINANCES: [Dominance; 3] = [Dominance::Right, Dominance::Balanced, Dominance::Left];

#[test]
fn the_segments_present_follow_the_dominance() {
    for dominance in DOMINANCES {
        let found: BTreeSet<Segment> = build(dominance)
            .branches
            .iter()
            .flat_map(|b| b.points.iter().filter_map(|p| p.segment))
            .collect();
        let expected: BTreeSet<Segment> = Segment::ALL
            .into_iter()
            .filter(|s| s.present_in(dominance))
            .collect();
        assert_eq!(found, expected, "{dominance:?}");
        // 区域の冠動脈と、枝の冠動脈がそろう
        for branch in &build(dominance).branches {
            for point in &branch.points {
                if let Some(segment) = point.segment {
                    assert_eq!(
                        segment.vessel(),
                        branch.vessel,
                        "{} {segment:?}",
                        branch.name
                    );
                }
            }
        }
    }
}

#[test]
fn branches_start_at_the_ostia_or_on_their_parent() {
    let tree = build(Dominance::Right);
    for branch in &tree.branches {
        let first = branch.points[0].position;
        let on_ostium = OSTIA.iter().any(|&o| distance(o, first) < 1e-6);
        // 側枝は、親の中心線から親の半径より内側で始まる
        let on_parent = tree.branches.iter().any(|other| {
            other.name != branch.name
                && other
                    .points
                    .iter()
                    .any(|p| distance(p.position, first) < p.radius_mm)
        });
        assert!(on_ostium || on_parent, "{} が浮いている", branch.name);
        // 入口部からの距離は、中心線に沿って増える
        for pair in branch.points.windows(2) {
            assert!(pair[1].from_ostium_mm > pair[0].from_ostium_mm);
        }
        assert!(
            branch
                .points
                .iter()
                .flat_map(|p| p.position)
                .all(f64::is_finite)
        );
    }
    let names: Vec<&str> = tree.branches.iter().map(|b| b.name).collect();
    for name in ["LAD", "LCx", "RCA", "S1", "D1", "D2", "M1", "RD", "RP"] {
        assert!(names.contains(&name), "{name} が無い");
    }
    assert!(!names.contains(&"CD"));
    assert!(
        build(Dominance::Left)
            .branches
            .iter()
            .any(|b| b.name == "CD")
    );
}

#[test]
fn the_main_arteries_pass_through_the_published_points() {
    // 標準の心臓は、論文の平均を STANDARD_SCALE 倍した大きさ(anatomy/pose.rs)
    let tree = build(Dominance::Right);
    let rows = main_rows();
    for row in rows.iter().filter(|r| r.position.is_some()) {
        let origin = if row.origin == Vessel::Rca {
            OSTIA[1]
        } else {
            OSTIA[0]
        };
        let target = add(origin, scale(row.position.unwrap(), STANDARD_SCALE));
        let nearest = tree
            .branches
            .iter()
            .filter(|b| ["LAD", "LCx", "RCA"].contains(&b.name))
            .flat_map(|b| b.points.iter())
            .map(|p| distance(p.position, target))
            .fold(f64::MAX, f64::min);
        // C4 は右優位には無い。R4 の中・遠位は使わない(十字から房室弁輪の側へ戻って U 字に見えるので、房室間溝に沿って延ばす)
        if row.segment == "C4" || (row.segment == "R4" && row.point != "p") {
            continue;
        }
        assert!(
            nearest < 0.8,
            "{}{} から {nearest:.2} mm",
            row.segment,
            row.point
        );
    }
}

#[test]
fn diameters_come_from_the_dominance_column_and_taper() {
    let radius = |dominance, name: &str, at: f64| {
        let tree = build(dominance);
        let branch = tree.branches.iter().find(|b| b.name == name).expect("枝");
        branch.points[((branch.points.len() - 1) as f64 * at) as usize].radius_mm
    };
    // 左主幹部(前下行枝の枝の始まり。#5)は 4.5 mm(右優位)
    let tree = build(Dominance::Right);
    let lm: Vec<f64> = tree.branches[0]
        .points
        .iter()
        .filter(|p| p.segment == Some(Segment::S5))
        .map(|p| p.radius_mm)
        .collect();
    assert!((lm[lm.len() / 2] * 2.0 - 4.5).abs() < 0.15, "{lm:?}");
    // 右冠動脈は、右優位で太く、左優位で細い。回旋枝は逆
    assert!(radius(Dominance::Right, "RCA", 0.5) > radius(Dominance::Left, "RCA", 0.5) + 0.3);
    assert!(radius(Dominance::Left, "LCx", 0.6) > radius(Dominance::Right, "LCx", 0.6) + 0.3);
    for name in ["LAD", "LCx", "RCA", "D1", "M1"] {
        assert!(
            radius(Dominance::Right, name, 0.0) > radius(Dominance::Right, name, 1.0),
            "{name}"
        );
    }
}

#[test]
fn the_shape_is_anatomical() {
    let tree = build(Dominance::Right);
    let branch = |name: &str| tree.branches.iter().find(|b| b.name == name).expect("枝");
    let last = |name: &str| branch(name).points.last().unwrap().position;
    // 前下行枝は前を通って心尖へ(左・前・下)。回旋枝は後ろへ回る。右冠動脈は右を回って後ろ・下へ
    let lad_middle = branch("LAD").points[branch("LAD").points.len() / 2].position;
    assert!(lad_middle[1] < OSTIA[0][1] - 20.0);
    assert!(last("LAD")[2] < OSTIA[0][2] - 60.0);
    assert!(last("LCx")[1] > OSTIA[0][1]);
    let rca = &branch("RCA").points;
    let rightmost = rca.iter().map(|p| p.position[0]).fold(f64::MAX, f64::min);
    assert!(rightmost < OSTIA[1][0] - 15.0);
    assert!(last("RCA")[2] < OSTIA[1][2] - 40.0);
    // 長さの目安(mm): 前下行枝 100〜200・右冠動脈 90〜200
    let length = |name: &str| {
        let points = &branch(name).points;
        points.last().unwrap().from_ostium_mm - points[0].from_ostium_mm
    };
    assert!(
        (100.0..200.0).contains(&length("LAD")),
        "LAD {}",
        length("LAD")
    );
    assert!(
        (90.0..200.0).contains(&length("RCA")),
        "RCA {}",
        length("RCA")
    );
    // 心臓の向き: 心尖は房室間溝の中心から左・前・下。房室間溝の半径は 30〜60 mm
    let heart = tree.heart;
    let axis = sub(heart.frame.apex, heart.frame.base);
    assert!(axis[0] > 0.0 && axis[1] < 0.0 && axis[2] < 0.0);
    assert!((30.0..60.0).contains(&heart.girth_mm), "{}", heart.girth_mm);
    assert!(dot(heart.frame.left, axis).abs() < 1e-6);
}

#[test]
fn right_ventricular_branches_mark_the_ends_of_segments_one_and_two() {
    for dominance in DOMINANCES {
        let tree = build(dominance);
        for (name, proximal, distal) in [
            ("RV", Segment::S1, Segment::S2),
            ("AM", Segment::S2, Segment::S3),
        ] {
            let branch = tree.branches.iter().find(|b| b.name == name).unwrap();
            let (p, i) = branch.parent.unwrap();
            let parent = &tree.branches[p];
            assert_eq!(parent.name, "RCA");
            assert_eq!(parent.points[i].segment, Some(proximal));
            assert_eq!(parent.points[i + 1].segment, Some(distal));
            let origin = parent.points[i];
            assert!(distance(branch.points[0].position, origin.position) < origin.radius_mm);
            assert!(branch.points[0].radius_mm < origin.radius_mm);
            assert_eq!(branch.points[0].arrival_ms, origin.arrival_ms);
            assert!(branch.points.iter().all(|p| p.segment.is_none()));
            for pair in branch.points.windows(2) {
                assert!(pair[0].radius_mm > pair[1].radius_mm);
                assert!(pair[0].arrival_ms < pair[1].arrival_ms);
            }
            let tip = branch.points.last().unwrap();
            assert!(
                distance(tip.position, tree.heart.frame.apex)
                    < distance(origin.position, tree.heart.frame.apex)
            );
        }
    }
}

#[test]
fn a_short_right_pda_can_share_the_inferior_groove_with_a_diagonal_branch() {
    let mut found = 0;
    for seed in 1..=24 {
        for (dominance, reach) in [
            (Dominance::Right, 30),
            (Dominance::Right, 75),
            (Dominance::Left, 30),
            (Dominance::Balanced, 30),
        ] {
            let s = TreeSpec {
                seed,
                pd_reach_pct: Some(reach),
                ..spec(dominance)
            };
            let tree = CoronaryTree::build(&s, OSTIA);
            let Some(diagonal) = tree.branches.iter().find(|b| b.name == "PRDA") else {
                continue;
            };
            assert_eq!((dominance, reach), (Dominance::Right, 30));
            let (p, i) = diagonal.parent.unwrap();
            assert_eq!(tree.branches[p].points[i].segment, Some(Segment::S3));
            let pd = tree.branches.iter().find(|b| b.name == "RD").unwrap();
            let (r, j) = pd.parent.unwrap();
            assert!(p == r && i < j);
            let frame = tree.heart.frame;
            let axis = unit_or(sub(frame.base, frame.apex), [0.0, 0.0, 1.0]);
            let end = |b: &sim_cath::anatomy::TreeBranch| {
                sub(b.points.last().unwrap().position, frame.apex)
            };
            let (a, b) = (end(diagonal), end(pd));
            assert!(dot(a, axis) < dot(b, axis));
            let radial = |p| unit_or(sub(p, scale(axis, dot(p, axis))), [0.0; 3]);
            assert!(dot(radial(a), radial(b)) > 0.99);
            assert!(
                diagonal
                    .points
                    .iter()
                    .all(|p| p.segment.is_none() && p.cross_density == 0.0)
            );
            found += 1;
        }
    }
    assert!((1..24).contains(&found));
}

#[test]
fn second_left_posterolateral_branch_needs_room_downstream_of_cp() {
    for dominance in [Dominance::Balanced, Dominance::Left] {
        let mut second = 0;
        for seed in 1..=36 {
            let s = TreeSpec {
                seed,
                course_pct: 80,
                marginals: Some(2),
                ..spec(dominance)
            };
            let tree = CoronaryTree::build(&s, OSTIA);
            let cp = tree.branches.iter().find(|b| b.name == "CP").unwrap();
            assert!(cp.points.iter().all(|p| p.segment == Some(Segment::S14)));
            let Some(ci) = tree.branches.iter().find(|b| b.name == "CI") else {
                continue;
            };
            let (p, start) = cp.parent.unwrap();
            let (q, next) = ci.parent.unwrap();
            assert_eq!(p, q);
            assert!(next >= start + 7);
            assert_eq!(tree.branches[p].name, "LCx");
            assert!(ci.points.iter().all(|p| p.segment == Some(Segment::S14)));
            second += 1;
        }
        assert!((1..36).contains(&second), "{dominance:?}: {second}");
    }
}

#[test]
fn posterior_descending_branch_starts_at_the_crux() {
    for dominance in DOMINANCES {
        let tree = build(dominance);
        let left = dominance == Dominance::Left;
        let name = if left { "CD" } else { "RD" };
        let pd = tree.branches.iter().find(|b| b.name == name).unwrap();
        let (parent, at) = pd.parent.unwrap();
        let trunk = &tree.branches[parent];
        assert_eq!(trunk.name, if left { "LCx" } else { "RCA" });
        if dominance == Dominance::Right {
            assert_eq!(trunk.points[at - 1].segment, Some(Segment::S3));
            assert_eq!(trunk.points[at].segment, Some(Segment::S4Av));
            for side in tree
                .branches
                .iter()
                .filter(|b| matches!(b.name, "RI" | "RP"))
            {
                let (p, i) = side.parent.unwrap();
                assert_eq!(p, parent);
                assert!(i > at);
            }
        } else {
            assert_eq!(at, trunk.points.len() - 1);
        }
    }
}

#[test]
fn side_branches_follow_the_heart_and_the_pd_runs_toward_the_apex() {
    for dominance in [Dominance::Right, Dominance::Balanced] {
        let tree = build(dominance);
        let frame = tree.heart.frame;
        let axis = sub(frame.base, frame.apex);
        let length = dot(axis, axis).sqrt();
        let h = |p: Vec3| dot(sub(p, frame.apex), axis) / (length * length);
        let branch = |name: &str| tree.branches.iter().find(|b| b.name == name).expect("枝");
        // 後下行枝は十字から心尖側へ下りる。溝に沿った到達割合は別に確かめる。
        let pd = branch("RD");
        assert!(h(pd.points.last().unwrap().position) < h(pd.points[0].position) * 0.4);
        // 対角枝・鈍縁枝の先は心尖を越えない(心尖を回り込むのは前下行枝だけ)
        for name in ["D1", "D2", "D3", "M1", "M2", "M3"] {
            let tip = branch(name).points.last().unwrap().position;
            assert!(h(tip) > 0.1, "{dominance:?} {name} {}", h(tip));
        }
        // 前下行枝は心尖(h = 0)まで届く
        let lowest = branch("LAD")
            .points
            .iter()
            .map(|p| h(p.position))
            .fold(f64::MAX, f64::min);
        assert!(lowest < 0.02, "{dominance:?} LAD {lowest}");
    }
}

#[test]
fn pd_reach_uses_the_arc_from_its_own_origin() {
    for dominance in DOMINANCES {
        let arc = |reach| {
            let mut s = spec(dominance);
            s.pd_reach_pct = reach;
            let tree = CoronaryTree::build(&s, OSTIA);
            let pd = tree
                .branches
                .iter()
                .find(|b| matches!(b.name, "RD" | "CD"))
                .unwrap();
            let (p, i) = pd.parent.unwrap();
            let start = tree.branches[p].points[i].position;
            distance(start, pd.points[0].position)
                + pd.points
                    .windows(2)
                    .map(|w| distance(w[0].position, w[1].position))
                    .sum::<f64>()
        };
        let full = arc(Some(100));
        for pct in [20, 25, 50, 75] {
            let mm = arc(Some(pct));
            assert!(mm > 10.0);
            assert!(
                (mm / full - f64::from(pct) / 100.0).abs() < 0.025,
                "{dominance:?} {pct} {mm}/{full}"
            );
        }
        assert_eq!(arc(None), arc(Some(75)));
    }
}

#[test]
fn right_posterolaterals_vary_in_number_length_and_origin() {
    let mut origins = BTreeSet::new();
    let mut different_lengths = 0;
    for seed in 1..=40 {
        let mut s = spec(Dominance::Right);
        s.seed = seed;
        let count = seed as usize % 4;
        s.posterolaterals = Some(count as u32);
        let t = CoronaryTree::build(&s, OSTIA);
        let lateral: Vec<_> = t
            .branches
            .iter()
            .filter(|b| matches!(b.name, "RI" | "RP" | "RPL3"))
            .collect();
        assert_eq!(lateral.len(), count);
        let (parent, crux) = t
            .branches
            .iter()
            .find(|b| b.name == "RD")
            .unwrap()
            .parent
            .unwrap();
        let end = t.branches[parent].points.len() - 1;
        let mut previous = crux;
        for side in &lateral {
            let (p, at) = side.parent.unwrap();
            assert!(p == parent && at > previous && at < end);
            assert!(
                side.points
                    .iter()
                    .all(|pt| pt.segment == Some(Segment::S4Av))
            );
            assert!(side.points[0].radius_mm <= t.branches[p].points[at].radius_mm);
            previous = at;
        }
        if count == 2 {
            let (_, at) = lateral[0].parent.unwrap();
            origins.insert((at - crux) * 100 / (end - crux));
            if lateral[0].points.len().abs_diff(lateral[1].points.len()) > 10 {
                different_lengths += 1;
            }
        }
    }
    assert!(origins.len() >= 4 && different_lengths >= 3);
}

#[test]
fn posterolaterals_leave_the_pda_groove_for_the_left_ventricular_wall() {
    for seed in 1..=60 {
        let count = 1 + seed as u32 % 3;
        let s = TreeSpec {
            seed,
            course_pct: 90,
            variation_pct: 75,
            branch_tortuosity_pct: Some(60),
            pd_reach_pct: Some(if seed % 2 == 0 { 30 } else { 90 }),
            posterolaterals: Some(count),
            ..spec(Dominance::Right)
        };
        let tree = CoronaryTree::build(&s, OSTIA);
        let frame = tree.heart.frame;
        let axis = unit_or(sub(frame.base, frame.apex), [0.0, 0.0, 1.0]);
        let radial = |p| {
            let v = sub(p, frame.apex);
            unit_or(sub(v, scale(axis, dot(v, axis))), [0.0; 3])
        };
        let pd = tree.branches.iter().find(|b| b.name == "RD").unwrap();
        let (parent, crux) = pd.parent.unwrap();
        let trunk = &tree.branches[parent].points;
        let groove = radial(trunk[crux].position);
        let mut found = 0;
        for b in &tree.branches {
            if b.points.iter().any(|p| p.segment == Some(Segment::S4Pd)) {
                assert_eq!(b.name, "RD");
            }
            if !matches!(b.name, "RI" | "RP" | "RPL3") {
                continue;
            }
            found += 1;
            let (p, at) = b.parent.unwrap();
            assert_eq!(p, parent);
            assert!(at > crux);
            let tip = radial(b.points.last().unwrap().position);
            // 後室間溝に沿う2本目の幹を作らない。角度は長軸まわりで測る。
            assert!(dot(tip, groove) < 0.98, "{seed} {}", b.name);
            assert!(dot(tip, frame.left) > dot(groove, frame.left));
        }
        assert_eq!(found, count, "{seed}");
    }
}

#[test]
fn inferior_septals_penetrate_the_septum_and_inherit_the_parent_flow() {
    for dominance in DOMINANCES {
        let mut s = spec(dominance);
        s.twigs_pct = 90;
        let tree = CoronaryTree::build(&s, OSTIA);
        let frame = tree.heart.frame;
        let axis = sub(frame.base, frame.apex);
        let radial = |point| {
            let r = sub(point, frame.apex);
            let projection = scale(axis, dot(axis, r) / dot(axis, axis));
            distance(r, projection)
        };
        let septals: Vec<_> = tree
            .branches
            .iter()
            .filter(|b| b.name == "posterior-septal")
            .collect();
        assert!(septals.len() >= 3);
        for b in septals {
            let (p, i) = b.parent.unwrap();
            let parent = &tree.branches[p];
            assert_eq!(
                parent.name,
                if dominance == Dominance::Left {
                    "CD"
                } else {
                    "RD"
                }
            );
            let start = parent.points[i];
            assert!(distance(start.position, b.points[0].position) <= start.radius_mm);
            assert!(b.points[0].radius_mm < start.radius_mm);
            assert!(
                b.points
                    .iter()
                    .all(|pt| pt.segment.is_none() && pt.arrival_ms >= start.arrival_ms)
            );
            assert!(radial(b.points.last().unwrap().position) < radial(start.position) - 2.0);
        }
    }
}

#[test]
fn the_course_varies_smoothly_and_keeps_the_ostia() {
    let still = build(Dominance::Right);
    let mut moved_spec = spec(Dominance::Right);
    moved_spec.course_pct = 100;
    let moved = CoronaryTree::build(&moved_spec, OSTIA);
    let lad = |t: &CoronaryTree| {
        t.branches
            .iter()
            .find(|b| b.name == "LAD")
            .unwrap()
            .points
            .clone()
    };
    let (a, b) = (lad(&still), lad(&moved));
    // 入口部は動かない。遠くは動くが、論文の位置のばらつき(標準偏差)ほどに収まる
    assert!(distance(a[0].position, b[0].position) < 1e-9);
    let far = distance(a.last().unwrap().position, b.last().unwrap().position);
    assert!((1.0..25.0).contains(&far), "{far}");
    // なめらか: 隣り合う点の間は 1 mm のまま大きく離れない(折れない)
    for pair in b.windows(2) {
        assert!(distance(pair[0].position, pair[1].position) < 2.0);
    }
    // 同じ種なら同じ形
    let again = CoronaryTree::build(&moved_spec, OSTIA);
    assert_eq!(
        lad(&moved).iter().map(|p| p.position).collect::<Vec<_>>(),
        lad(&again).iter().map(|p| p.position).collect::<Vec<_>>()
    );
}

#[test]
fn the_pd_and_lad_territories_and_the_left_main_vary() {
    let with = |change: &dyn Fn(&mut TreeSpec)| {
        let mut s = spec(Dominance::Right);
        change(&mut s);
        CoronaryTree::build(&s, OSTIA)
    };
    let h_of = |tree: &CoronaryTree, p: Vec3| {
        let frame = tree.heart.frame;
        let axis = sub(frame.base, frame.apex);
        dot(sub(p, frame.apex), axis) / dot(axis, axis)
    };
    let tip = |tree: &CoronaryTree, name: &str| {
        let b = tree.branches.iter().find(|b| b.name == name).unwrap();
        h_of(tree, b.points.last().unwrap().position)
    };
    // 後下行枝: 溝の 1/4 で終わる人から、心尖まで届く人まで
    let short = with(&|s| s.pd_reach_pct = Some(25));
    let long = with(&|s| s.pd_reach_pct = Some(100));
    assert!(tip(&short, "RD") > 0.6, "{}", tip(&short, "RD"));
    assert!(tip(&long, "RD") < 0.1, "{}", tip(&long, "RD"));
    // 前下行枝: 心尖の手前で終わる(A)・心尖まで(B)・回り込む(C)
    let lowest = |tree: &CoronaryTree| {
        let b = tree.branches.iter().find(|b| b.name == "LAD").unwrap();
        b.points
            .iter()
            .map(|p| h_of(tree, p.position))
            .fold(f64::MAX, f64::min)
    };
    let a = with(&|s| s.lad_reach_pct = Some(10));
    let b = with(&|s| s.lad_reach_pct = Some(50));
    let c = with(&|s| s.lad_reach_pct = Some(100));
    assert!(lowest(&a) > 0.1, "A {}", lowest(&a));
    assert!(
        lowest(&b) < 0.03 && tip(&b, "LAD") < 0.05,
        "B {}",
        tip(&b, "LAD")
    );
    assert!(tip(&c, "LAD") > 0.08, "C {}", tip(&c, "LAD"));
    // 先は細って終わる
    let lad_a = a.branches.iter().find(|b| b.name == "LAD").unwrap();
    let end = lad_a.points.last().unwrap();
    assert!(end.radius_mm < lad_a.points[lad_a.points.len() - 9].radius_mm);
    // 左主幹部の長さ: 回旋枝の始まりが、入口部から長さの比ほど離れる
    let fork = |tree: &CoronaryTree| {
        let lcx = tree.branches.iter().find(|b| b.name == "LCx").unwrap();
        distance(lcx.points[0].position, OSTIA[0])
    };
    let (stubby, normal, long_lm) = (
        fork(&with(&|s| s.lm_length_pct = Some(50))),
        fork(&build(Dominance::Right)),
        fork(&with(&|s| s.lm_length_pct = Some(180))),
    );
    assert!(
        stubby < normal * 0.75 && long_lm > normal * 1.5,
        "{stubby} {normal} {long_lm}"
    );
}

#[test]
fn branch_counts_the_ramus_and_fine_tortuosity_vary() {
    let names = |s: &TreeSpec| -> Vec<&'static str> {
        CoronaryTree::build(s, OSTIA)
            .branches
            .iter()
            .map(|b| b.name)
            .filter(|n| !n.starts_with("twig") && !n.starts_with("septal"))
            .collect()
    };
    let mut s = spec(Dominance::Right);
    let all = names(&s);
    for name in ["D1", "D2", "D3", "M1", "M2", "M3", "RI", "RP"] {
        assert!(all.contains(&name), "{name}");
    }
    assert!(!all.contains(&"RM"));
    // 対角枝 1・鈍縁枝 2・後側壁枝 0・中間枝あり
    s.diagonals = Some(1);
    s.marginals = Some(2);
    s.posterolaterals = Some(0);
    s.ramus = Some(1);
    let some = names(&s);
    assert!(some.contains(&"D1") && !some.contains(&"D2") && !some.contains(&"D3"));
    assert!(some.contains(&"M2") && !some.contains(&"M3"));
    assert!(!some.contains(&"RI") && !some.contains(&"RP"));
    assert!(some.contains(&"RM"));
    // 中間枝は左主幹部の分岐から出て、番号は無い
    let tree = CoronaryTree::build(&s, OSTIA);
    let ramus = tree.branches.iter().find(|b| b.name == "RM").unwrap();
    assert!(ramus.points.iter().all(|p| p.segment.is_none()));
    assert!(ramus.points.len() > 20);
    // 太さは対角枝と鈍縁枝の起始くらい(左主幹部の太さで始まらない)
    let lm = tree
        .branches
        .iter()
        .find(|b| b.name == "LAD")
        .unwrap()
        .points[0]
        .radius_mm;
    assert!(
        ramus.points[0].radius_mm < lm * 0.7,
        "{} vs {lm}",
        ramus.points[0].radius_mm
    );
    // 細かい蛇行: 側枝の弧 ÷ 弦が大きくなる(主な幹の近位は変えない)
    let arc = |t: &CoronaryTree, name: &str| {
        let b = t.branches.iter().find(|b| b.name == name).unwrap();
        let length: f64 = b
            .points
            .windows(2)
            .map(|w| distance(w[0].position, w[1].position))
            .sum();
        length / distance(b.points[0].position, b.points.last().unwrap().position)
    };
    let mut wavy = spec(Dominance::Right);
    wavy.branch_tortuosity_pct = Some(100);
    let (plain, bent) = (build(Dominance::Right), CoronaryTree::build(&wavy, OSTIA));
    let gain: f64 = ["D1", "D2", "M1", "M2", "RD"]
        .iter()
        .map(|n| arc(&bent, n) - arc(&plain, n))
        .sum();
    assert!(gain > 0.1, "{gain}");
    let lad =
        |t: &CoronaryTree| t.branches.iter().find(|b| b.name == "LAD").unwrap().points[30].position;
    assert!(distance(lad(&plain), lad(&bent)) < 1e-9);
}

#[test]
fn variation_preserves_landmarks_and_changes_branch_spacing_and_length() {
    let mut gaps = Vec::new();
    let mut lengths = Vec::new();
    let mut before = 0;
    let mut after = 0;
    for seed in 1..=96 {
        let s = TreeSpec {
            seed,
            course_pct: 90,
            tortuosity_pct: 45,
            variation_pct: 50,
            ..spec(Dominance::Right)
        };
        let tree = CoronaryTree::build(&s, OSTIA);
        let branch = |name: &str| tree.branches.iter().find(|b| b.name == name).unwrap();
        let at = |name: &str| branch(name).parent.unwrap().1;
        for group in [["D1", "D2", "D3"], ["M1", "M2", "M3"], ["S1", "S2", "S3"]] {
            for pair in group.windows(2) {
                assert!(at(pair[0]) < at(pair[1]), "種 {seed} {pair:?}");
            }
        }
        assert!(at("S1") < at("D2") && at("D2") < branch("LAD").points.len() - 1);
        assert!(at("RV") < at("AM") && at("AM") < at("RD"));
        gaps.push(at("D2") - at("D1"));
        lengths.push(branch("D1").points.len());
        if at("D1") < at("S1") {
            before += 1;
        } else if at("D1") > at("S1") {
            after += 1;
        }
    }
    gaps.sort_unstable();
    lengths.sort_unstable();
    assert!(gaps[72] - gaps[24] > 8);
    assert!(lengths[72] - lengths[24] > 15);
    assert!(before > 10 && after > 10);
}

#[test]
fn a_required_proximal_diagonal_stays_in_segment_six() {
    for seed in 1..=32 {
        let s = TreeSpec {
            seed,
            course_pct: 100,
            proximal_d1: true,
            ..spec(Dominance::Left)
        };
        let tree = CoronaryTree::build(&s, OSTIA);
        let d1 = tree.branches.iter().find(|b| b.name == "D1").unwrap();
        let (branch, origin) = d1.parent.unwrap();
        assert_eq!(
            tree.branches[branch].points[origin].segment,
            Some(Segment::S6)
        );
    }
}

#[test]
fn the_left_main_continues_into_the_lad_at_the_circumflex_origin() {
    for seed in 1..=24 {
        let s = TreeSpec {
            seed,
            course_pct: 90,
            tortuosity_pct: 60,
            ..spec(Dominance::Right)
        };
        let tree = CoronaryTree::build(&s, OSTIA);
        let (parent, fork) = tree.branches[1].parent.unwrap();
        let points = &tree.branches[parent].points;
        assert_eq!(points[fork].segment, Some(Segment::S5));
        let dir = |i: usize| unit_or(sub(points[i + 1].position, points[i].position), [0.0; 3]);
        assert!(dot(dir(fork - 1), dir(fork)) > 0.85, "種 {seed}");
    }
}

#[test]
fn strong_tortuosity_does_not_fold_the_branches_into_a_zigzag() {
    // 約 1 mm 間隔の点列。もとの弧長と比べ、短い折り返しの反復で
    // 同じ枝の長さが数倍になったり、隣り合う点が飛んだりしないこと。
    for dominance in DOMINANCES {
        for seed in 1..=32 {
            let s = TreeSpec {
                seed,
                variation_pct: 100,
                course_pct: 100,
                tortuosity_pct: 100,
                branch_tortuosity_pct: Some(100),
                ..spec(dominance)
            };
            let tree = CoronaryTree::build(&s, OSTIA);
            for branch in tree.branches {
                let points = &branch.points;
                if matches!(branch.name, "S1" | "S2" | "S3") {
                    for p in points.windows(3).take(5) {
                        let incoming = sub(p[1].position, p[0].position);
                        let outgoing = sub(p[2].position, p[1].position);
                        assert!(dot(incoming, outgoing) > 0.0, "{seed} {}", branch.name);
                    }
                }
                let mut arc_mm = 0.0;
                for pair in points.windows(2) {
                    let step = distance(pair[0].position, pair[1].position);
                    assert!(step < 2.0, "{seed} {}: {step} mm", branch.name);
                    arc_mm += step;
                }
                let original_mm = points.last().unwrap().from_ostium_mm - points[0].from_ostium_mm;
                assert!(
                    arc_mm < 1.5 * original_mm,
                    "{seed} {}: {arc_mm} / {original_mm} mm",
                    branch.name
                );
            }
        }
    }
}

#[test]
fn a_shepherds_crook_rca_rises_before_it_descends() {
    let top = |t: &CoronaryTree| {
        let rca = t.branches.iter().find(|b| b.name == "RCA").unwrap();
        rca.points
            .iter()
            .take(40)
            .map(|p| p.position[2])
            .fold(f64::MIN, f64::max)
    };
    let mut s = spec(Dominance::Right);
    s.rca_crook_mm = Some(12);
    let (plain, crook) = (build(Dominance::Right), CoronaryTree::build(&s, OSTIA));
    // 近位が入口部より頭側へ持ち上がる(ふつうは入口部からすぐ下りる)
    assert!(top(&crook) > OSTIA[1][2] + 4.0, "{}", top(&crook));
    assert!(top(&crook) > top(&plain) + 5.0);
}

#[test]
fn the_seed_varies_the_shape_but_the_same_seed_repeats() {
    let with = |seed, variation_pct, tortuosity_pct| {
        let spec = TreeSpec {
            seed,
            variation_pct,
            tortuosity_pct,
            ..spec(Dominance::Right)
        };
        CoronaryTree::build(&spec, OSTIA)
    };
    let tip = |tree: &CoronaryTree| tree.branches[1].points.last().unwrap().position;
    let a = with(7, 100, 60);
    assert_eq!(tip(&a), tip(&with(7, 100, 60)));
    let moved = distance(tip(&a), tip(&with(8, 100, 60)));
    assert!(moved > 1.0 && moved < 40.0, "{moved}");
    // ばらつき 0・蛇行 0 なら、種によらず平均の形
    assert_eq!(tip(&with(1, 0, 0)), tip(&with(99, 0, 0)));
    // 蛇行は、隣の点との間を大きく乱さない(1 mm ごとの点が 2 mm 以上離れない)
    for branch in &a.branches {
        for pair in branch.points.windows(2) {
            assert!(
                distance(pair[0].position, pair[1].position) < 2.0,
                "{}",
                branch.name
            );
        }
    }
}

#[test]
fn the_polar_conversion_follows_equation_3_of_the_paper() {
    // r 10・θ 90°(左)・Φ 0 → 左へ 10 mm。θ 0 → 前(−Y)。Φ 90° → 頭側
    let close = |a: Vec3, b: Vec3| distance(a, b) < 1e-9;
    assert!(close(polar_to_patient(10.0, 90.0, 0.0), [10.0, 0.0, 0.0]));
    assert!(close(polar_to_patient(10.0, 0.0, 0.0), [0.0, -10.0, 0.0]));
    assert!(close(polar_to_patient(10.0, 0.0, 90.0), [0.0, 0.0, 10.0]));
}
