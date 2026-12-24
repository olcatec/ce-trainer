//! 拍動の変位のテスト(部屋ごとの違い・つながり・周期)

use sim_cath::motion::{HeartFrame, HeartMotion};

/// 軸を +Z に置いた、長さ 90 mm の心臓(心尖が原点・房室弁輪が z = 90・左室の自由壁が +X)
fn motion() -> HeartMotion {
    HeartMotion::new(
        HeartFrame {
            apex: [0.0, 0.0, 0.0],
            base: [0.0, 0.0, 90.0],
            left: [1.0, 0.0, 0.0],
            roof: 1.6,
        },
        70,
    )
}

fn distance(a: [f64; 3], b: [f64; 3]) -> f64 {
    ((a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2) + (a[2] - b[2]).powi(2)).sqrt()
}

#[test]
fn the_apex_swings_slightly_forward_during_systole_and_returns() {
    let m = motion();
    let p = [30.0, 10.0, 60.0];
    assert!(distance(m.displace(p, 0.0), p) < 1e-9);
    let end_systole = m.cycle().end_systole_ms();
    let apex = [0.0; 3];
    let peak = m.displace(apex, end_systole);
    assert!((-3.0..-1.0).contains(&peak[1]));
    assert!(peak[0].abs() + peak[2].abs() < 1e-9);
    let mid = m.displace([0.0, 0.0, 45.0], end_systole);
    let base = m.displace([0.0, 0.0, 90.0], end_systole);
    assert!(peak[1] < mid[1] && mid[1] < base[1] && base[1].abs() < 1e-9);
    assert!(distance(m.displace(apex, m.cycle().length_ms), apex) < 1e-9);
}

#[test]
fn the_av_plane_descends_more_on_the_right_ventricular_side() {
    let m = motion();
    let t = m.cycle().end_systole_ms();
    let descent = |x: f64| 90.0 - m.displace([x, 0.0, 90.0], t)[2];
    let rv = descent(-40.0);
    let lv = descent(40.0);
    // 右室の自由壁(TAPSE の目安 24 mm)> 左室の自由壁(MAPSE の目安 14 mm)
    assert!((rv - 24.0).abs() < 0.5, "右室の側 {rv}");
    assert!((lv - 14.0).abs() < 0.5, "左室の側 {lv}");
    // 心尖に近いほど小さい
    let mid = 45.0 - m.displace([40.0, 0.0, 45.0], t)[2];
    assert!(mid < lv && mid > 0.0);
}

#[test]
fn right_free_wall_shortens_before_the_tricuspid_annulus_finishes_descending() {
    let m = motion();
    let descent = |point: [f64; 3], t| point[2] - m.displace(point, t)[2];
    let peak = |point| {
        (0..500)
            .map(f64::from)
            .max_by(|&a, &b| descent(point, a).total_cmp(&descent(point, b)))
            .expect("測定区間")
    };
    let annulus = [-40.0, 0.0, 90.0];
    let end = peak(annulus);
    let apex_end = peak([-22.0, 0.0, 16.0]);
    assert!((15.0..50.0).contains(&(end - apex_end)));
    let fraction = |t| descent(annulus, end * t) / descent(annulus, end);
    assert!((0.14..0.25).contains(&fraction(0.25)));
    assert!((0.50..0.65).contains(&fraction(0.50)));
    assert!((0.83..0.96).contains(&fraction(0.75)));
    assert!(descent(annulus, end + 150.0) < 12.0);
}

#[test]
fn right_av_groove_moves_more_anteriorly_than_at_the_ostium_and_margin() {
    let m = motion();
    let excursion = |p| distance(p, m.displace(p, 360.0));
    // 心臓の座標で入口、右冠動脈の中間点、鋭縁付近の代表位置。
    let origin = excursion([-7.0, -24.0, 96.0]);
    let middle = excursion([-31.0, -16.0, 92.0]);
    let margin = excursion([-42.0, 7.0, 83.0]);
    assert!(origin < margin && margin < middle);
    assert!((11.0..18.0).contains(&origin));
    assert!((22.0..30.0).contains(&middle));
    assert!((19.0..26.0).contains(&margin));
}

#[test]
fn the_right_ventricular_free_wall_moves_inward_more_than_the_left() {
    let m = motion();
    let t = m.cycle().end_systole_ms();
    let inward = |x: f64| {
        let q = m.displace([x, 0.0, 45.0], t);
        let center = m.displace([0.0, 0.0, 45.0], t);
        x.abs() - q[0].hypot(q[1] - center[1])
    };
    assert!(inward(-40.0) > inward(40.0));
    assert!(inward(40.0) > 1.0 && inward(-40.0) < 8.0);
}

#[test]
fn the_left_side_twists_more_and_apex_and_base_turn_opposite_ways() {
    let m = motion();
    let t = m.cycle().end_systole_ms();
    let angle = |x: f64, z: f64| {
        let q = m.displace([x, 0.0, z], t);
        (q[1] - m.displace([0.0, 0.0, z], t)[1]).atan2(q[0])
            - if x < 0.0 { std::f64::consts::PI } else { 0.0 }
    };
    let apex_side = angle(30.0, 15.0);
    let base_side = angle(30.0, 85.0);
    // +Z は心尖から基部へ向く。心尖から見たとき -Z 回りが反時計回り。
    assert!(apex_side < -0.14 && base_side > 0.06);
    assert!((12.0..16.0).contains(&(base_side - apex_side).to_degrees()));
    // 右室の自由壁のねじれは、左室よりずっと小さい
    let rv = angle(-30.0, 15.0);
    let rv =
        (rv + std::f64::consts::PI).rem_euclid(2.0 * std::f64::consts::PI) - std::f64::consts::PI;
    assert!(rv.abs() < apex_side.abs() * 0.5);
}

#[test]
fn atria_lengthen_during_ventricular_systole_and_shrink_at_atrial_systole() {
    let m = motion();
    let end_systole = m.cycle().end_systole_ms();
    // 心房の天井は動かず、床(弁輪)が下がるので、心房は伸びる
    let roof = [0.0, 0.0, 90.0 * 1.6];
    assert!(distance(m.displace(roof, end_systole), roof) < 1e-9);
    let floor = m.displace([20.0, 0.0, 90.0], end_systole);
    assert!(floor[2] < 85.0);
    // 心房の壁(軸から 40 mm): 収縮末期で最大・心房の収縮の前でその間・R 波で元の位置(最小)
    let wall = [40.0, 0.0, 120.0];
    let radius = |t: f64| {
        let q = m.displace(wall, t);
        (q[0] * q[0] + q[1] * q[1]).sqrt()
    };
    let pre_a = m.cycle().length_ms - 161.0;
    let reservoir = radius(end_systole) - 40.0;
    let booster = radius(pre_a) - radius(m.cycle().length_ms - 0.5);
    assert!(
        (3.0..=5.0).contains(&reservoir),
        "最大までの広がり {reservoir} mm"
    );
    // 心房の収縮での壁の動きは 1 枚あたり 約 2 mm(文献 2〜2.5 mm)。縮みすぎて跳ね返らない
    assert!((1.2..=2.5).contains(&booster), "心房の収縮 {booster} mm");
    let mut t = pre_a;
    let mut previous = radius(t);
    while t < m.cycle().length_ms {
        let now = radius(t);
        assert!(now <= previous + 1e-9 && now >= 40.0 - 1e-9);
        previous = now;
        t += 1.0;
    }
}

#[test]
fn atrial_contraction_brings_the_annulus_back_by_about_a_third() {
    let m = motion();
    let descent = |x: f64, t: f64| 90.0 - m.displace([x, 0.0, 90.0], t)[2];
    let pre_a = m.cycle().length_ms - 161.0;
    // 心房の収縮で戻る弁輪: 左室の側 約 4〜5 mm(僧帽弁輪 4.6〜5.4 mm: Peverill 2019)・右室の側 約 7 mm
    let lv = descent(40.0, pre_a);
    let rv = descent(-40.0, pre_a);
    assert!((3.8..=5.6).contains(&lv), "左室の側 {lv}");
    assert!((6.0..=8.5).contains(&rv), "右室の側 {rv}");
}

#[test]
fn the_field_is_continuous_across_the_av_plane_and_in_time() {
    let m = motion();
    for t in [100.0, 250.0, 344.0, 500.0, 780.0] {
        for x in [-35.0, -10.0, 0.0, 10.0, 35.0] {
            let below = m.displace([x, 5.0, 89.9], t);
            let above = m.displace([x, 5.0, 90.1], t);
            assert!(distance(below, above) < 0.5, "弁輪で飛ぶ(t={t}・x={x})");
        }
    }
    let p = [30.0, -15.0, 70.0];
    let mut previous = m.displace(p, 0.0);
    let mut t = 1.0;
    while t < m.cycle().length_ms * 2.0 {
        let now = m.displace(p, t);
        assert!(distance(now, previous) < 0.5, "時間で飛ぶ(t={t})");
        previous = now;
        t += 1.0;
    }
}

#[test]
fn the_motion_repeats_every_beat() {
    let m = motion();
    let p = [-30.0, 20.0, 80.0];
    for t in [50.0, 300.0, 600.0] {
        let a = m.displace(p, t);
        let b = m.displace(p, t + 2.0 * m.cycle().length_ms);
        assert!(distance(a, b) < 1e-9);
    }
}

#[test]
fn quiet_breathing_moves_the_heart_caudally_and_the_apex_more_than_the_base() {
    use sim_cath::case::Breath;
    use sim_cath::motion::Rhythm;
    let frame = HeartFrame {
        // 心尖は弁輪の左・前・下(患者の座標: x 左・y 後ろ・z 頭側)
        apex: [60.0, -50.0, -60.0],
        base: [0.0, 0.0, 0.0],
        left: [1.0, 0.0, 0.0],
        roof: 1.6,
    };
    let rhythm = Rhythm {
        breath: Some(Breath::Quiet),
        ..Rhythm::default()
    };
    let m = HeartMotion::with_rhythm(frame, &rhythm);
    let still = HeartMotion::new(frame, 70);
    // 吸気の山(横隔膜 15 mm)の時刻を探し、拍動を除いた呼吸だけの動きを見る
    let mut peak = 0.0;
    let mut best = 0.0;
    let mut t = 0.0;
    while t < 5_000.0 {
        let b = m.phases(t).breath_mm;
        if b > best {
            best = b;
            peak = t;
        }
        t += 5.0;
    }
    assert!((best - 15.0).abs() < 0.5, "横隔膜 {best}");
    let shift = |p: [f64; 3]| {
        let a = m.displace(p, peak);
        let b = still.displace(p, peak);
        [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
    };
    let base = shift([0.0, 0.0, 0.0]);
    let apex = shift([60.0, -50.0, -60.0]);
    // 弁輪の中心: 尾側へ 3.6 mm・前へ 1.3 mm(上行大動脈 3.6 mm: Ruff 2026)
    assert!((base[2] + 3.6).abs() < 0.2 && (base[1] + 1.3).abs() < 0.2);
    // 心尖は弁輪より大きく下がる(左室 5.7 mm)。右へも少し
    assert!(apex[2] < base[2] - 1.0 && apex[2] > -8.0, "心尖 {apex:?}");
    assert!(apex[0] < 0.0);
}

#[test]
fn mitral_descent_peaks_in_speed_before_inward_motion() {
    // 健常者の MRI (Simpson 2013, Table 2)。体積の変化率や回転速度とは区別する。
    for bpm in [45, 70, 100, 120] {
        let beat = sim_cath::motion::Beat::new(bpm);
        let end = beat.end_systole_ms();
        let peak = |value: fn(sim_cath::motion::Phases) -> f64| {
            let mut last = 0.0;
            let mut fastest = 0.0;
            let mut at = 0.0;
            for ms in 1..=end.ceil() as u32 {
                let now = value(beat.phases(f64::from(ms)));
                assert!(now >= last, "収縮中に逆行 {bpm} bpm, {ms} ms");
                if now - last > fastest {
                    fastest = now - last;
                    at = (f64::from(ms) - 0.5) / end;
                }
                last = now;
            }
            at
        };
        assert!((0.14..0.20).contains(&peak(|p| p.lv_longitudinal)));
        assert!((0.29..0.39).contains(&peak(|p| p.lv_radial)));
    }
}

#[test]
fn left_basal_motion_varies_with_wall_and_distance_from_the_axis() {
    let m = motion();
    let end = m.cycle().end_systole_ms();
    let descend = |x, y, t| 90.0 - m.displace([x, y, 90.0], t)[2];
    assert!(descend(30.0, 20.0, end) > descend(30.0, -20.0, end) + 1.0);
    assert!(descend(40.0, 0.0, end) > descend(26.0, 0.0, end) + 2.0);
    let early = descend(40.0, 0.0, end * 0.25) / descend(40.0, 0.0, end);
    assert!((0.20..0.32).contains(&early));
    assert!((descend(0.01, 0.0, end) - descend(-0.01, 0.0, end)).abs() < 0.05);
}

#[test]
fn torsion_unwinds_before_longitudinal_filling() {
    let m = motion();
    let rotation = |z: f64, t: f64| {
        let p = m.displace([30.0, 0.0, z], t);
        (p[1] - m.displace([0.0, 0.0, z], t)[1]).atan2(p[0])
    };
    let twist = |t: f64| rotation(85.0, t) - rotation(15.0, t);
    let end = m.cycle().end_systole_ms();
    // 初期は一緒に反時計回り。心基部だけが反転する。
    assert!(rotation(15.0, 45.0) < 0.0 && rotation(85.0, 45.0) < 0.0);
    assert!(twist(45.0).abs() < 0.005);
    assert!(rotation(15.0, 210.0) < 0.0 && rotation(85.0, 210.0) > 0.0);
    assert!((0.40..0.65).contains(&(twist(end + 70.0) / twist(end))));
    assert!(m.phases(end + 70.0).lv_longitudinal > 0.88);
    assert!(twist(end + 155.0) < 0.15 * twist(end));
    assert!(twist(m.cycle().length_ms - 1.0).abs() < 1e-9);
}

#[test]
fn rotation_and_shortening_join_continuously_for_short_and_long_beats() {
    for bpm in [30, 70, 100, 150, 180] {
        let cycle = sim_cath::motion::Cycle::new(bpm);
        let mut last = cycle.phases(0.0);
        for ms in 1..=(cycle.length_ms * 2.0) as u32 {
            let p = cycle.phases(f64::from(ms));
            assert!((p.apical_rotation - last.apical_rotation).abs() < 0.03);
            assert!((p.basal_rotation - last.basal_rotation).abs() < 0.03);
            for (now, before) in [
                (p.lv_longitudinal, last.lv_longitudinal),
                (p.lv_radial, last.lv_radial),
                (p.rv_free_wall, last.rv_free_wall),
                (p.rv_annulus, last.rv_annulus),
            ] {
                assert!((0.0..=1.0).contains(&now));
                assert!((now - before).abs() < 0.03, "{bpm} bpm, {ms} ms");
            }
            last = p;
        }
    }
}
