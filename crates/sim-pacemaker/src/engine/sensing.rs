//! 波高(感度)テストと、自己調律の所見の記録。

use super::{Event, Sim, check_range, reject};
use crate::device::{Chamber, SensingParams};
use crate::error::SimError;
use crate::findings::Rhythm;

/// この数の自己の拍を測ると、波高テストは自動で終わる
pub(super) const SENSING_BEATS: u32 = 3;

impl Sim {
    /// その部屋のリードの、自己の興奮の波高(µV)
    pub(super) fn wave_uv(&self, chamber: Chamber) -> Option<u32> {
        let lead = self.lead(chamber)?;
        match chamber {
            Chamber::A => lead.p_wave_uv,
            Chamber::V => lead.r_wave_uv,
        }
    }

    pub(super) fn start_sensing(&mut self, params: SensingParams) -> Result<(), SimError> {
        if self.device.in_temporary() {
            return reject("テストはすでに始まっています");
        }
        if self.lead(params.chamber).is_none() {
            return reject("心房リードが無いので、心房の波高は測れません");
        }
        self.check_mode(params.mode)?;
        let senses_chamber = params.mode.senses()
            && match params.chamber {
                Chamber::A => params.mode.uses_a(),
                Chamber::V => params.mode.uses_v(),
            };
        if !senses_chamber {
            return reject("このモードは、測る部屋を感知しません");
        }
        check_range("rate_bpm", params.rate_bpm, 30, 150)?;
        check_range("av_delay_ms", params.av_delay_ms, 30, 350)?;

        let t = self.tick;
        self.device.start_sensing(t, params);
        self.tracker.of(params.chamber).sensing_tests_run += 1;
        self.tracker.vv_tracking = true;
        self.events.push(Event::SensingTestStarted {
            tick: t,
            chamber: params.chamber,
            mode: params.mode,
            rate_bpm: params.rate_bpm,
        });
        Ok(())
    }

    /// 自己の興奮を、波高テストの中なら測る。決まった数を測ったらテストを終える
    pub(super) fn measure(&mut self, t: u64, chamber: Chamber) {
        let Some(sensing) = self.device.sensing.as_mut() else {
            return;
        };
        if sensing.params.chamber != chamber {
            return;
        }
        sensing.beats += 1;
        let done = sensing.beats >= SENSING_BEATS;
        let amplitude_uv = self.wave_uv(chamber).unwrap_or(0);
        self.events.push(Event::SensingMeasured {
            tick: t,
            chamber,
            amplitude_uv,
        });
        if done {
            self.finish_sensing(t);
        }
    }

    /// 波高テストを終え、恒久の設定へ戻す。自己の拍を 1 つでも測っていれば、その波高を結果にする
    pub(super) fn finish_sensing(&mut self, t: u64) -> bool {
        let Some(sensing) = self.device.stop_sensing() else {
            return false;
        };
        let chamber = sensing.params.chamber;
        self.tracker.test_duration_ms += t - sensing.started_tick;
        let measured_uv = if sensing.beats > 0 {
            self.wave_uv(chamber)
        } else {
            None
        };
        if measured_uv.is_some() {
            self.tracker.of(chamber).measured_uv = measured_uv;
        }
        self.events.push(Event::SensingTestStopped {
            tick: t,
            chamber,
            measured_uv,
        });
        true
    }

    pub(super) fn report_rhythm(&mut self, rhythm: Rhythm) -> Result<(), SimError> {
        self.tracker.reported_rhythm = Some(rhythm);
        self.events.push(Event::RhythmReported { tick: self.tick });
        Ok(())
    }
}
