//! 症例の値と組み合わせの検査。矛盾した症例(その優位に無い区域の病変など)は、描く前に断る。

use crate::case::{Case, Lesion, LesionKind};
use crate::error::CathError;
use crate::segment::Segment;

/// AHA の狭窄度
const SEVERITIES: [u32; 6] = [25, 50, 75, 90, 99, 100];

fn fail<T>(message: impl Into<String>) -> Result<T, CathError> {
    Err(CathError::Case(message.into()))
}

fn in_range(name: &str, value: i64, min: i64, max: i64) -> Result<(), CathError> {
    if value < min || value > max {
        return fail(format!("{name} は {min}〜{max} にしてください({value})"));
    }
    Ok(())
}

impl Case {
    pub fn check(&self) -> Result<(), CathError> {
        if self.sim != "cath" {
            return fail("sim が cath ではありません");
        }
        if self.seed.parse::<u64>().is_err() {
            return fail("seed は 0 以上の整数の文字列にしてください");
        }
        in_range("version", i64::from(self.version), 1, 9999)?;
        let sizes = &self.anatomy.size_pct;
        for (name, value) in [("lad", sizes.lad), ("lcx", sizes.lcx), ("rca", sizes.rca)] {
            in_range(&format!("size_pct.{name}"), i64::from(value), 60, 140)?;
        }
        in_range(
            "tortuosity_pct",
            i64::from(self.anatomy.tortuosity_pct),
            0,
            100,
        )?;
        let heart = &self.anatomy.heart;
        in_range("heart.size_pct", i64::from(heart.size_pct), 70, 140)?;
        for (name, value) in [
            ("frontal_ddeg", heart.frontal_ddeg),
            ("axial_ddeg", heart.axial_ddeg),
            ("roll_ddeg", heart.roll_ddeg),
        ] {
            in_range(&format!("heart.{name}"), i64::from(value), -300, 300)?;
        }
        in_range(
            "heart_rate_bpm",
            i64::from(self.patient.heart_rate_bpm),
            40,
            120,
        )?;
        in_range("rr_jitter_ms", i64::from(self.patient.rr_jitter_ms), 0, 200)?;
        in_range(
            "volume_ul",
            i64::from(self.injection.volume_ul),
            1000,
            15_000,
        )?;
        in_range(
            "injection.duration_ms",
            i64::from(self.injection.duration_ms),
            500,
            8000,
        )?;
        in_range("lao_ddeg", i64::from(self.view.lao_ddeg), -900, 900)?;
        in_range("cranial_ddeg", i64::from(self.view.cranial_ddeg), -500, 500)?;
        in_range("fov_mm", i64::from(self.view.fov_mm), 100, 300)?;
        in_range("fps", i64::from(self.clip.fps), 5, 30)?;
        in_range(
            "clip.duration_ms",
            i64::from(self.clip.duration_ms),
            2000,
            15_000,
        )?;
        in_range("size_px", i64::from(self.clip.size_px), 256, 1024)?;
        let injection_end = self.injection.start_ms + self.injection.duration_ms;
        if injection_end > self.clip.duration_ms {
            return fail("注入が動画の長さの中に収まっていません");
        }
        if self.lesions.is_empty() {
            return fail("病変が 1 つ以上要ります");
        }
        for lesion in &self.lesions {
            self.check_lesion(lesion)?;
        }
        self.check_wall()?;
        self.check_quiz()
    }

    fn check_wall(&self) -> Result<(), CathError> {
        for infarct in &self.wall.infarcts {
            self.check_present(infarct.segment, "梗塞")?;
            in_range(
                "infarct.position_pct",
                i64::from(infarct.position_pct),
                0,
                100,
            )?;
            in_range(
                "infarct.transmural_pct",
                i64::from(infarct.transmural_pct),
                0,
                100,
            )?;
        }
        let mut seen = [false; 18];
        for item in &self.wall.overrides {
            in_range("wall.lv_segment", i64::from(item.lv_segment), 1, 17)?;
            let slot = &mut seen[item.lv_segment as usize];
            if *slot {
                return fail("左室の同じ区域の上書きが 2 つあります");
            }
            *slot = true;
        }
        Ok(())
    }

    fn check_lesion(&self, lesion: &Lesion) -> Result<(), CathError> {
        let segment = lesion.segment;
        self.check_present(segment, "病変")?;
        in_range("position_pct", i64::from(lesion.position_pct), 0, 100)?;
        in_range("length_dmm", i64::from(lesion.length_dmm), 10, 600)?;
        in_range(
            "eccentricity_pct",
            i64::from(lesion.eccentricity_pct),
            0,
            100,
        )?;
        if !SEVERITIES.contains(&lesion.severity_pct) {
            return fail("severity_pct は 25・50・75・90・99・100 のどれかにしてください");
        }
        let occluded = lesion.severity_pct == 100;
        match (lesion.kind, occluded, &lesion.cto) {
            (LesionKind::Stenosis, false, None) | (LesionKind::AcuteOcclusion, true, None) => {}
            (LesionKind::Cto, true, Some(_)) => {}
            (LesionKind::Stenosis, ..) => {
                return fail("狭窄(stenosis)は 100 % 未満で、cto の指定は付けません");
            }
            (LesionKind::AcuteOcclusion, ..) => {
                return fail("急性の閉塞は 100 % で、cto の指定は付けません");
            }
            (LesionKind::Cto, ..) => return fail("CTO は 100 % で、cto の指定が要ります"),
        }
        in_range("thrombus", i64::from(lesion.thrombus), 0, 5)?;
        let blocked = lesion.thrombus >= 5 || lesion.dissection.is_some_and(|d| d.occludes());
        match lesion.kind {
            LesionKind::Stenosis if blocked => {
                return fail(
                    "TIMI 血栓 5・閉塞する解離(NHLBI F・SCAD 4)は、急性の閉塞(acute_occlusion)にしてください",
                );
            }
            LesionKind::AcuteOcclusion if (1..=4).contains(&lesion.thrombus) => {
                return fail("閉塞した血栓は TIMI 血栓 5 にしてください");
            }
            LesionKind::AcuteOcclusion if !blocked && lesion.dissection.is_some() => {
                return fail("閉塞する解離は NHLBI F か SCAD 4 にしてください");
            }
            LesionKind::Cto if lesion.thrombus > 0 || lesion.dissection.is_some() => {
                return fail("CTO には血栓・解離を付けません");
            }
            _ => {}
        }
        let injected = self.injection.vessel;
        let Some(cto) = &lesion.cto else {
            if segment.vessel() != injected {
                return fail(
                    "病変のある冠動脈を造影していません(造影しない側に置けるのは CTO だけ)",
                );
            }
            return Ok(());
        };
        in_range("bridging", i64::from(cto.bridging), 0, 6)?;
        for collateral in &cto.collaterals {
            self.check_present(collateral.donor, "側副血行路の供血側")?;
            self.check_present(collateral.recipient, "側副血行路の受ける側")?;
            in_range("werner_cc", i64::from(collateral.werner_cc), 0, 2)?;
            in_range("rentrop", i64::from(collateral.rentrop), 0, 3)?;
            if collateral.recipient.vessel() != segment.vessel() {
                return fail("側副血行路の受ける側は、閉塞した冠動脈の区域にしてください");
            }
        }
        // 造影しない側の CTO は、造影する側から来る側副血行路が無いと何も写らない
        let fed = cto
            .collaterals
            .iter()
            .any(|collateral| collateral.donor.vessel() == injected);
        if segment.vessel() != injected && !fed {
            return fail("造影しない側の CTO には、造影する側からの側副血行路が要ります");
        }
        Ok(())
    }

    fn check_present(&self, segment: Segment, what: &str) -> Result<(), CathError> {
        if !segment.present_in(self.anatomy.dominance) {
            return fail(format!(
                "{what}の区域 #{} は、この優位の型にはありません",
                segment.label()
            ));
        }
        Ok(())
    }

    fn check_quiz(&self) -> Result<(), CathError> {
        in_range("tier", i64::from(self.quiz.tier), 1, 3)?;
        if self.quiz.answer.is_empty() {
            return fail("quiz.answer が空です");
        }
        // 初めの版: 正解は病変の区域そのもの
        let mut lesions: Vec<Segment> = self.lesions.iter().map(|lesion| lesion.segment).collect();
        let mut answer = self.quiz.answer.clone();
        lesions.sort();
        lesions.dedup();
        answer.sort();
        answer.dedup();
        if lesions != answer {
            return fail("quiz.answer は病変の区域と同じにしてください");
        }
        for segment in &self.quiz.answer {
            if !self.quiz.accept.contains(segment) {
                return fail("quiz.accept は answer を含めてください");
            }
        }
        for &segment in &self.quiz.accept {
            self.check_present(segment, "受け付ける")?;
        }
        Ok(())
    }
}
