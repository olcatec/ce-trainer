//! 3D の呼吸器と回路に、点検の前から描く「目で見える異常」(`view.visible`)。
//!
//! オーナー決定(2026-12-14): 実際に目で見えるものだけを入れる。入れるのは、回路の水(吸気の枝・呼気の枝・ウォータートラップ)と、
//! 外れた接続(回路外れ = Y ピースとチューブの接続)。カフ圧・フィルターや人工鼻の目詰まり・チューブの深さのずれ・
//! 接続のゆるみ(回路のリーク)・カフ漏れ・マスクのずれは、触るか計らないと分からないので入れない(点検の結果でだけ分かる)。
//! 直す(`fix`)と、その出来事は対応したになり、ここから消える。
//!
//! いまの出来事から作る表示の値で、状態を持たず、状態のハッシュは変わらない。
//! 出来事の種類の名前は出さない(箇所と量の段階だけ)。

use serde::Serialize;

use crate::incident::Incidents;
use crate::modifiers::PERMIL;
use crate::scenario::Site;

/// 水の量の段階。回路の水のモデルは量を持たないので、出来事の進み(`ramp_ms`)から決める【独自】
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum WaterLevel {
    /// 少したまっている(進みが半分未満)
    Low,
    /// たまっている(進みが半分以上。`ramp_ms` が 0 の出来事は、起きた時から)。ウォータートラップは「いっぱい」
    High,
}

/// 水のたまっている箇所と量の段階
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct WaterView {
    /// 吸気の枝・呼気の枝・ウォータートラップ
    pub site: Site,
    pub level: WaterLevel,
}

/// 目で見える異常
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
pub struct VisibleView {
    /// 回路の水(`Site::ALL` の並び)
    pub water: Vec<WaterView>,
    /// 外れている接続の箇所(いまは Y ピースだけ)
    pub disconnected: Vec<Site>,
}

/// いまの出来事から、目で見える異常を作る(`clock` は通しの刻み)
pub fn visible(incidents: &Incidents, clock: u64) -> VisibleView {
    let water_list = incidents.water_progress(clock);
    let water = Site::ALL
        .iter()
        .filter_map(|&site| {
            let progress = water_list
                .iter()
                .filter(|(at, _)| *at == site)
                .map(|&(_, progress)| progress)
                .max()?;
            let level = if progress * 2 < PERMIL {
                WaterLevel::Low
            } else {
                WaterLevel::High
            };
            Some(WaterView { site, level })
        })
        .collect();
    let disconnected = if incidents.disconnected() {
        vec![Site::YPiece]
    } else {
        Vec::new()
    };
    VisibleView {
        water,
        disconnected,
    }
}
