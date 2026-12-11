//! 論文の計測値(Dodge 1988・1992)のデータの検査。写し間違いを機械的に拾う

use std::collections::HashMap;

fn rows(text: &str) -> Vec<HashMap<String, String>> {
    let mut lines = text.lines().filter(|line| !line.starts_with('#'));
    let header: Vec<&str> = lines.next().expect("見出しの行").split(',').collect();
    lines
        .filter(|line| !line.trim().is_empty())
        .map(|line| {
            header
                .iter()
                .zip(line.split(','))
                .map(|(k, v)| ((*k).to_string(), v.trim_matches('"').to_string()))
                .collect()
        })
        .collect()
}

fn num(row: &HashMap<String, String>, key: &str) -> Option<f64> {
    row.get(key).and_then(|v| v.parse().ok())
}

/// 論文の (r, θ, Φ) を自前の座標(mm・+X 左・+Y 背中側・+Z 頭側)へ
fn cartesian(r: f64, theta_deg: f64, phi_deg: f64) -> [f64; 3] {
    let (t, p) = (theta_deg.to_radians(), phi_deg.to_radians());
    [r * p.cos() * t.sin(), -r * p.cos() * t.cos(), r * p.sin()]
}

const MAIN: &str = include_str!("../data/dodge1992_main_segments.csv");
const BRANCHES: &str = include_str!("../data/dodge1992_branches.csv");
const POINTS: &str = include_str!("../data/dodge1988_points.csv");

#[test]
fn the_main_table_has_13_segments_with_three_subsegments() {
    let main = rows(MAIN);
    assert_eq!(main.len(), 39);
    let mut segments: Vec<&str> = main.iter().map(|r| r["segment"].as_str()).collect();
    segments.dedup();
    assert_eq!(
        segments,
        [
            "LM", "L1", "L2", "L3", "L4", "C1", "C2", "C3", "C4", "R1", "R2", "R3", "R4"
        ]
    );
    for row in &main {
        assert!(["p", "m", "d"].contains(&row["point"].as_str()));
        let expected = if row["segment"].starts_with('R') {
            "rca"
        } else {
            "lca"
        };
        assert_eq!(row["origin"], expected);
    }
    assert_eq!(rows(BRANCHES).len(), 57);
    assert_eq!(rows(POINTS).len(), 47);
}

#[test]
fn right_dominant_diameters_taper_along_each_artery() {
    let main = rows(MAIN);
    let diameter = |segment: &str, point: &str| {
        main.iter()
            .find(|r| r["segment"] == segment && r["point"] == point)
            .and_then(|r| num(r, "rca_dominant_d_01mm"))
            .map(|d| d / 10.0)
    };
    // 右優位では、回旋枝の遠位(C4)や右の遠位(R4)が無い人もいる。あるところまでで比べる
    for artery in [
        ["L1", "L2", "L3", "L4"],
        ["C1", "C2", "C3", "C4"],
        ["R1", "R2", "R3", "R4"],
    ] {
        let along: Vec<f64> = artery
            .iter()
            .flat_map(|segment| ["p", "m", "d"].map(|point| diameter(segment, point)))
            .flatten()
            .collect();
        let (first, last) = (along[0], *along.last().expect("遠位"));
        assert!(along.len() >= 9, "{artery:?}: {}", along.len());
        assert!(first > last + 1.0, "{artery:?}: {first} → {last}");
        assert!((2.5..=5.0).contains(&first) && (0.8..=2.5).contains(&last));
    }
    // 左主幹部がいちばん太い
    let lm = diameter("LM", "m").expect("左主幹部");
    assert!(
        main.iter()
            .filter_map(|r| num(r, "rca_dominant_d_01mm"))
            .all(|d| d / 10.0 <= lm + 1e-9)
    );
    // Murray の法則の目安: 左主幹部³ ≈ 前下行枝³ + 回旋枝³(±35 %)
    let (l, c) = (diameter("L1", "p").unwrap(), diameter("C1", "p").unwrap());
    let ratio = lm.powi(3) / (l.powi(3) + c.powi(3));
    assert!((0.65..=1.35).contains(&ratio), "Murray {ratio}");
}

#[test]
fn locations_put_the_lad_down_the_front_and_the_rca_round_the_right() {
    let main = rows(MAIN);
    let at = |segment: &str, point: &str| {
        let row = main
            .iter()
            .find(|r| r["segment"] == segment && r["point"] == point)
            .expect("その点");
        cartesian(
            num(row, "r_mm").unwrap(),
            num(row, "theta_deg").unwrap(),
            num(row, "phi_deg").unwrap(),
        )
    };
    // 心尖の前下行枝: 左の入口部から 12 cm ほど、左・前・下
    let apex = at("L4", "p");
    let distance = (apex[0].powi(2) + apex[1].powi(2) + apex[2].powi(2)).sqrt();
    assert!((115.0..130.0).contains(&distance));
    assert!(apex[0] > 0.0 && apex[1] < 0.0 && apex[2] < -50.0);
    // 回旋枝は後ろへ回る
    assert!(at("C3", "m")[1] > 0.0);
    // 右冠動脈: 近位は前、中ほど(鋭縁)は右、遠位(後下行枝の手前)は後ろ・下
    assert!(at("R1", "m")[1] < 0.0);
    assert!(at("R2", "m")[0] < -20.0);
    let crux = at("R3", "m");
    assert!(crux[1] > 0.0 && crux[2] < -30.0);
}

#[test]
fn the_1988_table_matches_the_1992_reprint_of_the_same_points() {
    let main = rows(MAIN);
    let points = rows(POINTS);
    let reprint = |segment: &str, point: &str| {
        main.iter()
            .find(|r| r["segment"] == segment && r["point"] == point)
            .map(|r| (num(r, "r_mm"), num(r, "theta_deg"), num(r, "phi_deg")))
            .unwrap()
    };
    let original = |location: &str| {
        points
            .iter()
            .find(|r| r["location"] == location)
            .map(|r| (num(r, "r_mm"), num(r, "theta_deg"), num(r, "phi_deg")))
            .unwrap()
    };
    assert_eq!(original("L1 proximal"), reprint("L1", "p"));
    assert_eq!(original("L2 mid"), reprint("L2", "m"));
    assert_eq!(original("L3 mid"), reprint("L3", "m"));
    assert_eq!(original("L4 proximal (apex)"), reprint("L4", "p"));
}
