//! 造影剤の注入と、カスプへの逆流のテスト

use sim_cath::motion::Cycle;
use sim_cath::reflux::RefluxSpec;

/// 左冠動脈の手押しの目安(2.1 mL/秒)。流れは収縮期 1.5・拡張期 2.8 mL/秒
fn left() -> RefluxSpec {
    RefluxSpec {
        start_ms: 800.0,
        duration_ms: 5000.0,
        rate_ul_s: 2100.0,
        flow_systole_ul_s: 1500.0,
        flow_diastole_ul_s: 2800.0,
        pool_volume_ul: 2600.0,
        residual_per_beat: 0.33,
        plume: 0.5,
    }
}

/// 右冠動脈の手押しの目安(1.7 mL/秒)。流れは収縮期 0.9・拡張期 1.4 mL/秒
fn right() -> RefluxSpec {
    RefluxSpec {
        rate_ul_s: 1700.0,
        flow_systole_ul_s: 900.0,
        flow_diastole_ul_s: 1400.0,
        ..left()
    }
}

/// 注入した量のうち、洞へあふれた割合
fn refluxed_fraction(spec: &RefluxSpec, cycle: &Cycle) -> f64 {
    let (mut injected, mut refluxed) = (0.0, 0.0);
    let mut t = 0.0;
    while t < 7000.0 {
        let rate = spec.injection_rate(t);
        injected += rate;
        refluxed += (rate - spec.coronary_flow(cycle, t)).max(0.0);
        t += 2.0;
    }
    refluxed / injected
}

#[test]
fn sampled_flow_matches_integration_from_zero() {
    for spec in [left(), right()] {
        let cycle = Cycle::new(71);
        let mut sum = 0.0;
        let mut s = 0.0;
        while s < cycle.length_ms {
            sum += spec.coronary_flow(&cycle, s);
            s += 2.0;
        }
        let mean = sum / (cycle.length_ms / 2.0);
        for step in [10.0, 3.25, 0.5] {
            let curve = spec.flow_time_curve(&cycle, step, 1000);
            for i in [0, 1, 2, 3, 99, 625, 999] {
                let time = i as f64 * step;
                let mut t = 0.0;
                let mut total = 0.0;
                while t < time {
                    total += spec.coronary_flow(&cycle, t) / mean * (time - t).min(2.0);
                    t += 2.0;
                }
                assert_eq!(curve[i], total as f32);
            }
        }
    }
}

#[test]
fn nothing_happens_before_the_injection() {
    let state = left().at(&Cycle::new(70), 500.0);
    assert_eq!(state.pool, 0.0);
    assert_eq!(state.inlet, 0.0);
    assert_eq!(state.reflux_ul_s, 0.0);
    assert_eq!(state.catheter, 0.0);
}

#[test]
fn left_coronary_refluxes_in_systole_and_dilutes_in_diastole() {
    let cycle = Cycle::new(70);
    let spec = left();
    // 手押しの山を挟む拡張期と収縮期。注入を強めている途中とは分けて比べる。
    let beat = 4.0 * cycle.length_ms;
    let diastole = spec.at(&cycle, beat - 200.0);
    let systole = spec.at(&cycle, beat + 200.0);
    assert!(systole.reflux_ul_s > 500.0);
    assert_eq!(systole.inlet, 1.0);
    assert_eq!(diastole.reflux_ul_s, 0.0);
    assert!((diastole.inlet - 0.89).abs() < 0.01);
    // カテーテルの内腔は、注入を始めると満ちる
    assert_eq!(systole.catheter, 1.0);
}

#[test]
fn the_cusp_fills_during_injection_and_clears_within_a_few_beats() {
    let cycle = Cycle::new(70);
    let spec = left();
    let mut peak = 0.0_f64;
    let mut t = 0.0;
    let end_ms = spec.start_ms + spec.duration_ms;
    while t < end_ms {
        peak = peak.max(spec.at(&cycle, t).pool);
        t += 20.0;
    }
    assert!(peak > 0.03 && peak <= 1.0, "洞の濃さの山 {peak}");
    // 注入を止めて 3 拍の後には、ほとんど残らない
    let after = spec.at(&cycle, end_ms + 3.0 * cycle.length_ms).pool;
    assert!(after < peak * 0.1, "3 拍後 {after}(山 {peak})");
    // カテーテルの内腔の造影剤は残る
    assert_eq!(spec.at(&cycle, 6500.0).catheter, 1.0);
}

#[test]
fn faster_injection_and_slower_flow_give_more_reflux() {
    let cycle = Cycle::new(70);
    let normal = refluxed_fraction(&left(), &cycle);
    let hard = refluxed_fraction(
        &RefluxSpec {
            rate_ul_s: 4000.0,
            ..left()
        },
        &cycle,
    );
    let slow_flow = refluxed_fraction(
        &RefluxSpec {
            flow_systole_ul_s: 500.0,
            flow_diastole_ul_s: 900.0,
            ..left()
        },
        &cycle,
    );
    // 調査の見積もり: 左で注入量の約 10 %(2.1 mL/秒)〜 40 %(4 mL/秒)
    assert!((0.05..0.22).contains(&normal), "左・手押し {normal}");
    assert!((0.3..0.55).contains(&hard), "左・4 mL/秒 {hard}");
    assert!(slow_flow > normal * 2.0);
}

#[test]
fn right_coronary_refluxes_more_than_left() {
    let cycle = Cycle::new(70);
    let left_fraction = refluxed_fraction(&left(), &cycle);
    let right_fraction = refluxed_fraction(&right(), &cycle);
    // 調査の見積もり: 右は 30〜60 %
    assert!(right_fraction > left_fraction);
    assert!((0.2..0.6).contains(&right_fraction), "右 {right_fraction}");
    // 右は拡張期にもあふれる
    let diastole = right().at(&cycle, 4.0 * cycle.length_ms - 200.0);
    assert!(diastole.reflux_ul_s > 0.0);
}

#[test]
fn values_stay_in_range() {
    let cycle = Cycle::new(95);
    let spec = RefluxSpec {
        rate_ul_s: 6000.0,
        pool_volume_ul: 1500.0,
        ..right()
    };
    let mut t = 0.0;
    while t < 7000.0 {
        let s = spec.at(&cycle, t);
        for value in [s.catheter, s.inlet, s.pool, s.plume] {
            assert!((0.0..=1.0).contains(&value), "範囲の外 {value}(t = {t})");
        }
        t += 35.0;
    }
}

#[test]
fn ejection_washes_out_what_had_pooled_before_it() {
    // 閉塞に近い流れ(ほとんどがあふれる)で、駆出の前後の溜まりを比べる
    let spec = RefluxSpec {
        flow_systole_ul_s: 50.0,
        flow_diastole_ul_s: 50.0,
        ..right()
    };
    let cycle = Cycle::new(70);
    // 注入の始まりから 2 拍ほど後の、ある拍の駆出の終わり
    let beat = cycle.length_ms;
    let end = (2000.0 / beat).ceil() * beat + cycle.end_systole_ms();
    let state = spec.at(&cycle, end + 4.0);
    assert_eq!(state.ejection, 1.0);
    assert!(state.since_ejection_ms < 10.0);
    // 駆出の始まりより、終わりの方が少ない(吸い出された)
    assert!(state.pool_before_ejection > state.pool + 0.05, "{state:?}");
    // 駆出の時間の合計は、拍の数 × 駆出の時間くらい
    let beats = (end + 4.0) / beat;
    assert!(
        (state.transport_ms / cycle.ejection_ms - beats).abs() < 1.5,
        "{state:?}"
    );
}

#[test]
fn hand_pressure_varies_and_releases_gradually() {
    for duration_ms in [900.0, 3400.0, 5000.0] {
        let spec = RefluxSpec {
            duration_ms,
            ..left()
        };
        let at = |p: f64| spec.injection_rate(spec.start_ms + p * duration_ms) / spec.rate_ul_s;
        assert_eq!(at(0.0), 0.0);
        assert!(at(0.05) > 0.0 && at(0.05) < at(0.1));
        assert!(at(0.1) < at(0.33) && at(0.33) < at(0.46));
        assert!(at(0.46) > at(0.56) && at(0.56) > at(0.83));
        assert!(at(0.83) > at(0.95) && at(0.95) > 0.0);
        assert_eq!(at(1.0), 0.0);
        assert_eq!(
            spec.at(&Cycle::new(70), 1900.0),
            spec.at(&Cycle::new(70), 1900.0)
        );
    }
    assert_eq!(
        RefluxSpec {
            duration_ms: 0.0,
            ..left()
        }
        .injection_rate(800.0),
        0.0
    );
}

#[test]
fn arterial_display_rises_quickly_and_stays_dense_across_beats() {
    for spec in [left(), right()] {
        for bpm in [55, 70, 90] {
            let cycle = Cycle::new(bpm);
            let mut dense_ms = 0;
            for ms in 0..=6500 {
                let t = f64::from(ms);
                let raw = spec.inlet(&cycle, t);
                let shown = spec.arterial_inlet(&cycle, t);
                assert!(shown >= raw - 1e-12 && shown <= 1.0);
                if ms <= 800 || ms >= 5800 {
                    assert_eq!(shown, 0.0);
                }
                if (1500..=5200).contains(&ms) {
                    assert!(shown >= 0.97, "{bpm} bpm, {ms} ms, {shown}");
                }
                if shown >= 0.8 {
                    dense_ms += 1;
                }
            }
            assert!((4000..4100).contains(&dense_ms), "{bpm} bpm, {dense_ms} ms");
        }
    }
}

#[test]
fn arterial_display_scales_with_injection_duration_and_strength() {
    let cycle = Cycle::new(70);
    let spec = RefluxSpec {
        start_ms: 250.0,
        duration_ms: 2000.0,
        ..right()
    };
    // 立ち上がりと消退の中間では半分の濃さ。注入がないときは描かない。
    for t in [390.0, 2130.0] {
        assert!((spec.arterial_inlet(&cycle, t) - 0.5).abs() < 1e-10);
    }
    let mut weak = spec;
    weak.rate_ul_s = 100.0;
    assert!(weak.arterial_inlet(&cycle, 1000.0) < 0.15);
    weak.rate_ul_s = 0.0;
    assert_eq!(weak.arterial_inlet(&cycle, 1000.0), 0.0);
}

#[test]
fn longer_ramp_preserves_the_injected_volume_before_reflux() {
    for spec in [left(), right()] {
        let volume_ul: f64 = (0..spec.duration_ms as u32)
            .map(|ms| spec.injection_rate(spec.start_ms + f64::from(ms)) / 1000.0)
            .sum();
        // 0.1.5 の強弱を積分すると 3.4 秒 × 0.85095。逆流を引く前の総量だけを比較する。
        let previous_ul = spec.rate_ul_s * 3.4 * 0.85095;
        assert!((volume_ul / previous_ul - 1.0).abs() < 0.0001);
    }
}
