//! 症例の検査と、正解・ハッシュのテスト

use serde_json::{Value, json};
use sim_cath::truth::{is_correct, truth_hash};
use sim_cath::{Case, Segment};

/// 右優位・左冠動脈の造影・#7 に 90 % の狭窄
fn base() -> Value {
    json!({
        "id": "ca-001", "version": 1, "sim": "cath", "seed": "8301",
        "anatomy": { "dominance": "right", "size_pct": { "lad": 100, "lcx": 95, "rca": 105 }, "tortuosity_pct": 20 },
        "patient": { "heart_rate_bpm": 68, "rr_jitter_ms": 20, "breath": "hold" },
        "injection": { "vessel": "lca", "volume_ul": 7000, "duration_ms": 3600, "start_ms": 600, "reflux": true },
        "view": { "lao_ddeg": -300, "cranial_ddeg": -250, "fov_mm": 180 },
        "clip": { "fps": 15, "duration_ms": 7000, "size_px": 512 },
        "lesions": [{
            "segment": "7", "kind": "stenosis", "position_pct": 40,
            "severity_pct": 90, "length_dmm": 120, "eccentricity_pct": 60
        }],
        "quiz": { "answer": ["7"], "accept": ["7"], "tier": 2 }
    })
}

fn with(change: impl FnOnce(&mut Value)) -> Result<Case, sim_cath::CathError> {
    let mut value = base();
    change(&mut value);
    Case::from_json(&value.to_string())
}

/// 右冠動脈 #2 の CTO を、左冠動脈の造影で見る(中隔枝の側副血行路で 4PD が染まる)
fn rca_cto(collaterals: Value) -> Value {
    json!({
        "segment": "2", "kind": "cto", "position_pct": 50, "severity_pct": 100,
        "length_dmm": 250, "eccentricity_pct": 0,
        "cto": { "stump": "tapered", "calcification": "mild", "bend_gt45": false, "bridging": 2,
                 "collaterals": collaterals }
    })
}

#[test]
fn a_valid_case_is_accepted() {
    let case = with(|_| {}).expect("正しい症例");
    assert_eq!(case.seed_value(), 8301);
    assert!(is_correct(&case, Segment::S7));
    assert!(!is_correct(&case, Segment::S6));
}

#[test]
fn unknown_fields_and_wrong_sim_are_rejected() {
    assert!(with(|v| v["extra"] = json!(1)).is_err());
    assert!(with(|v| v["sim"] = json!("pacemaker")).is_err());
    assert!(with(|v| v["seed"] = json!("abc")).is_err());
    assert!(with(|v| v["lesions"][0]["segment"] = json!("4")).is_err());
}

#[test]
fn segments_must_exist_for_the_dominance() {
    // 右優位には #15 が無い
    assert!(
        with(|v| {
            v["lesions"][0]["segment"] = json!("15");
            v["quiz"] = json!({ "answer": ["15"], "accept": ["15"], "tier": 3 });
        })
        .is_err()
    );
    // 左優位なら #15 がある
    assert!(
        with(|v| {
            v["anatomy"]["dominance"] = json!("left");
            v["lesions"][0]["segment"] = json!("15");
            v["quiz"] = json!({ "answer": ["15"], "accept": ["15"], "tier": 3 });
        })
        .is_ok()
    );
    // 左優位には 4PD が無い
    assert!(
        with(|v| {
            v["anatomy"]["dominance"] = json!("left");
            v["injection"]["vessel"] = json!("rca");
            v["lesions"][0]["segment"] = json!("4PD");
            v["quiz"] = json!({ "answer": ["4PD"], "accept": ["4PD"], "tier": 3 });
        })
        .is_err()
    );
}

#[test]
fn severity_and_kind_must_agree() {
    assert!(with(|v| v["lesions"][0]["severity_pct"] = json!(80)).is_err());
    assert!(with(|v| v["lesions"][0]["severity_pct"] = json!(100)).is_err());
    assert!(
        with(|v| {
            v["lesions"][0]["kind"] = json!("acute_occlusion");
            v["lesions"][0]["severity_pct"] = json!(100);
        })
        .is_ok()
    );
    assert!(with(|v| v["lesions"][0]["kind"] = json!("cto")).is_err());
}

#[test]
fn a_stenosis_must_be_in_the_injected_artery() {
    assert!(with(|v| v["injection"]["vessel"] = json!("rca")).is_err());
}

#[test]
fn a_contralateral_cto_needs_a_collateral_from_the_injected_side() {
    let quiz = json!({ "answer": ["2"], "accept": ["2"], "tier": 3 });
    assert!(
        with(|v| {
            v["lesions"] = json!([rca_cto(json!([]))]);
            v["quiz"] = quiz.clone();
        })
        .is_err()
    );
    let septal = json!([{ "kind": "septal", "donor": "7", "recipient": "4PD", "werner_cc": 1, "rentrop": 2 }]);
    assert!(
        with(|v| {
            v["lesions"] = json!([rca_cto(septal.clone())]);
            v["quiz"] = quiz.clone();
        })
        .is_ok()
    );
    // 閉塞した側を造影するなら、側副血行路が無くてもよい(断端だけが写る)
    assert!(
        with(|v| {
            v["injection"]["vessel"] = json!("rca");
            v["lesions"] = json!([rca_cto(json!([]))]);
            v["quiz"] = quiz.clone();
        })
        .is_ok()
    );
    // 受ける側は、閉塞した冠動脈の区域
    let wrong = json!([{ "kind": "septal", "donor": "7", "recipient": "12", "werner_cc": 1, "rentrop": 2 }]);
    assert!(
        with(|v| {
            v["lesions"] = json!([rca_cto(wrong)]);
            v["quiz"] = quiz;
        })
        .is_err()
    );
}

#[test]
fn the_answer_is_the_lesion_segment_and_accept_contains_it() {
    assert!(with(|v| v["quiz"]["answer"] = json!(["6"])).is_err());
    assert!(with(|v| v["quiz"]["accept"] = json!(["6"])).is_err());
    let case = with(|v| v["quiz"]["accept"] = json!(["7", "6"])).expect("隣も受け付ける");
    assert!(is_correct(&case, Segment::S6));
}

#[test]
fn injection_must_fit_in_the_clip() {
    assert!(with(|v| v["clip"]["duration_ms"] = json!(3000)).is_err());
}

#[test]
fn truth_hash_depends_only_on_scored_values() {
    let a = truth_hash(&with(|_| {}).expect("症例"));
    assert_eq!(a.len(), 16);
    assert_eq!(a, truth_hash(&with(|_| {}).expect("症例")));
    // 見た目だけの値(蛇行)を変えても同じ
    assert_eq!(
        a,
        truth_hash(&with(|v| v["anatomy"]["tortuosity_pct"] = json!(60)).expect("症例"))
    );
    // 心臓の大きさと傾きも見た目だけ
    let posed =
        json!({ "size_pct": 120, "frontal_ddeg": 150, "axial_ddeg": -100, "roll_ddeg": 50 });
    assert_eq!(
        a,
        truth_hash(&with(|v| v["anatomy"]["heart"] = posed).expect("症例"))
    );
    // 採点に関わる値(狭窄度・角度)を変えると変わる
    assert_ne!(
        a,
        truth_hash(&with(|v| v["lesions"][0]["severity_pct"] = json!(75)).expect("症例"))
    );
    assert_ne!(
        a,
        truth_hash(&with(|v| v["view"]["lao_ddeg"] = json!(500)).expect("症例"))
    );
}

#[test]
fn the_heart_pose_is_optional_and_checked() {
    let case = with(|_| {}).expect("症例");
    assert_eq!(case.anatomy.heart.size_pct, 100);
    let heart = |value: Value| with(|v| v["anatomy"]["heart"] = value);
    assert!(
        heart(json!({ "size_pct": 130, "frontal_ddeg": -250, "axial_ddeg": 0, "roll_ddeg": 0 }))
            .is_ok()
    );
    assert!(
        heart(json!({ "size_pct": 150, "frontal_ddeg": 0, "axial_ddeg": 0, "roll_ddeg": 0 }))
            .is_err()
    );
    assert!(
        heart(json!({ "size_pct": 100, "frontal_ddeg": 0, "axial_ddeg": 400, "roll_ddeg": 0 }))
            .is_err()
    );
    assert!(heart(json!({ "size_pct": 100 })).is_err());
}

#[test]
fn lesion_appearance_is_optional_and_checked() {
    // 形・石灰化・血栓・解離は省ける(既定は滑らか・石灰化なし・血栓なし・解離なし)
    let case = with(|_| {}).expect("正しい症例");
    assert_eq!(case.lesions[0].thrombus, 0);
    assert!(case.lesions[0].dissection.is_none());
    let look = |v: &mut Value| {
        let lesion = &mut v["lesions"][0];
        lesion["morphology"] = json!("ulcerated");
        lesion["calcification"] = json!("severe");
        lesion["thrombus"] = json!(3);
        lesion["dissection"] = json!("nhlbi_c");
    };
    assert!(with(look).is_ok());
    assert!(with(|v| v["lesions"][0]["morphology"] = json!("lipid")).is_err());
    assert!(with(|v| v["lesions"][0]["thrombus"] = json!(6)).is_err());
    assert!(with(|v| v["lesions"][0]["dissection"] = json!("scad5")).is_err());
    // 閉塞する血栓・解離は、急性の閉塞(100 %)にする
    assert!(with(|v| v["lesions"][0]["thrombus"] = json!(5)).is_err());
    assert!(with(|v| v["lesions"][0]["dissection"] = json!("nhlbi_f")).is_err());
    let occlusion = |v: &mut Value, change: (&str, Value)| {
        v["lesions"][0]["kind"] = json!("acute_occlusion");
        v["lesions"][0]["severity_pct"] = json!(100);
        v["lesions"][0][change.0] = change.1;
    };
    assert!(with(|v| occlusion(v, ("thrombus", json!(5)))).is_ok());
    assert!(with(|v| occlusion(v, ("dissection", json!("scad4")))).is_ok());
    assert!(with(|v| occlusion(v, ("thrombus", json!(3)))).is_err());
    assert!(with(|v| occlusion(v, ("dissection", json!("nhlbi_b")))).is_err());
    // 見た目の項目は、正解のハッシュに入れない
    assert_eq!(
        truth_hash(&with(|_| {}).unwrap()),
        truth_hash(&with(look).unwrap())
    );
}

#[test]
fn wall_motion_is_optional_and_checked() {
    // 省けば冠動脈の木からだけ。梗塞と区域ごとの上書きを書ける
    let case = with(|_| {}).expect("正しい症例");
    assert!(case.wall.infarcts.is_empty());
    let wall = |v: &mut Value| {
        v["wall"] = json!({
            "infarcts": [{"segment": "7", "position_pct": 30, "transmural_pct": 80, "phase": "chronic"}],
            "overrides": [{"lv_segment": 4, "motion": "dyskinesis"}]
        });
    };
    assert!(with(wall).is_ok());
    assert!(
        with(|v| v["wall"] = json!({"overrides": [{"lv_segment": 18, "motion": "akinesis"}]}))
            .is_err()
    );
    assert!(
        with(|v| v["wall"] = json!({"overrides": [
            {"lv_segment": 3, "motion": "akinesis"},
            {"lv_segment": 3, "motion": "normal"}
        ]}))
        .is_err()
    );
    assert!(
        with(|v| v["wall"] = json!({"infarcts": [
            {"segment": "7", "position_pct": 30, "transmural_pct": 120, "phase": "acute"}
        ]}))
        .is_err()
    );
    // 見た目だけなので、正解のハッシュに入れない
    assert_eq!(
        truth_hash(&with(|_| {}).unwrap()),
        truth_hash(&with(wall).unwrap())
    );
}
