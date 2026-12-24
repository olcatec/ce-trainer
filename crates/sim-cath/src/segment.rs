//! 冠動脈の区域(AHA の 15 区域。日本の読み方に合わせて #4 を 4AV・4PD に分ける)と、優位の型。
//!
//! 優位ごとにどの区域があるかは、監修で確かめる前の仮の決まり(docs/models/cath.md「区域と優位」)。

use serde::{Deserialize, Serialize};

/// 造影する血管(カテーテルを入れる入口部)
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Vessel {
    /// 左冠動脈(#5〜#15)
    Lca,
    /// 右冠動脈(#1〜#4)
    Rca,
}

/// 後下行枝・後側壁枝がどちらの冠動脈から出るか
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Dominance {
    /// 右優位: 後下行枝(4PD)と房室枝(4AV)が右冠動脈から出る
    Right,
    /// 左優位: 後下行枝(#15)が回旋枝から出る。右冠動脈は #3 まで
    Left,
    /// バランス型: 後下行枝(4PD)は右冠動脈から、後側壁は回旋枝(#14)から
    Balanced,
}

/// AHA の区域。症例と回答では "1"〜"15"・"4AV"・"4PD" と書く
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
pub enum Segment {
    #[serde(rename = "1")]
    S1,
    #[serde(rename = "2")]
    S2,
    #[serde(rename = "3")]
    S3,
    #[serde(rename = "4AV")]
    S4Av,
    #[serde(rename = "4PD")]
    S4Pd,
    #[serde(rename = "5")]
    S5,
    #[serde(rename = "6")]
    S6,
    #[serde(rename = "7")]
    S7,
    #[serde(rename = "8")]
    S8,
    #[serde(rename = "9")]
    S9,
    #[serde(rename = "10")]
    S10,
    #[serde(rename = "11")]
    S11,
    #[serde(rename = "12")]
    S12,
    #[serde(rename = "13")]
    S13,
    #[serde(rename = "14")]
    S14,
    #[serde(rename = "15")]
    S15,
}

impl Segment {
    /// 回答の画面に並べる順(右冠動脈 → 左主幹部・前下行枝 → 回旋枝)
    pub const ALL: [Segment; 16] = [
        Segment::S1,
        Segment::S2,
        Segment::S3,
        Segment::S4Av,
        Segment::S4Pd,
        Segment::S5,
        Segment::S6,
        Segment::S7,
        Segment::S8,
        Segment::S9,
        Segment::S10,
        Segment::S11,
        Segment::S12,
        Segment::S13,
        Segment::S14,
        Segment::S15,
    ];

    /// 症例と回答での書き方
    pub fn label(self) -> &'static str {
        match self {
            Segment::S1 => "1",
            Segment::S2 => "2",
            Segment::S3 => "3",
            Segment::S4Av => "4AV",
            Segment::S4Pd => "4PD",
            Segment::S5 => "5",
            Segment::S6 => "6",
            Segment::S7 => "7",
            Segment::S8 => "8",
            Segment::S9 => "9",
            Segment::S10 => "10",
            Segment::S11 => "11",
            Segment::S12 => "12",
            Segment::S13 => "13",
            Segment::S14 => "14",
            Segment::S15 => "15",
        }
    }

    /// ハッシュに入れる番号(並びの順)
    pub fn code(self) -> u64 {
        Segment::ALL
            .iter()
            .position(|&segment| segment == self)
            .map_or(0, |index| index as u64 + 1)
    }

    /// この区域が属する冠動脈
    pub fn vessel(self) -> Vessel {
        match self {
            Segment::S1 | Segment::S2 | Segment::S3 | Segment::S4Av | Segment::S4Pd => Vessel::Rca,
            _ => Vessel::Lca,
        }
    }

    /// その優位の型で、この区域があるか
    pub fn present_in(self, dominance: Dominance) -> bool {
        match (self, dominance) {
            (Segment::S4Av, Dominance::Right) => true,
            (Segment::S4Av, _) => false,
            (Segment::S4Pd, Dominance::Left) => false,
            (Segment::S15, Dominance::Left) => true,
            (Segment::S15, _) => false,
            _ => true,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn labels_round_trip_through_json() {
        for segment in Segment::ALL {
            let json = serde_json::to_string(&segment).expect("JSON にできる");
            assert_eq!(json, format!("\"{}\"", segment.label()));
            let back: Segment = serde_json::from_str(&json).expect("JSON から戻せる");
            assert_eq!(back, segment);
        }
        assert!(serde_json::from_str::<Segment>("\"4\"").is_err());
        assert!(serde_json::from_str::<Segment>("\"16\"").is_err());
    }

    #[test]
    fn vessels() {
        assert_eq!(Segment::S3.vessel(), Vessel::Rca);
        assert_eq!(Segment::S4Pd.vessel(), Vessel::Rca);
        assert_eq!(Segment::S5.vessel(), Vessel::Lca);
        assert_eq!(Segment::S15.vessel(), Vessel::Lca);
    }

    #[test]
    fn segments_by_dominance() {
        let count = |dominance| {
            Segment::ALL
                .iter()
                .filter(|segment| segment.present_in(dominance))
                .count()
        };
        // 右優位: #15 が無い。左優位: 4AV・4PD が無い。バランス型: 4AV と #15 が無い
        assert_eq!(count(Dominance::Right), 15);
        assert_eq!(count(Dominance::Left), 14);
        assert_eq!(count(Dominance::Balanced), 14);
        assert!(Segment::S4Pd.present_in(Dominance::Balanced));
        assert!(!Segment::S4Av.present_in(Dominance::Balanced));
    }

    #[test]
    fn codes_are_unique_and_stable() {
        let codes: Vec<u64> = Segment::ALL.iter().map(|segment| segment.code()).collect();
        assert_eq!(codes, (1..=16).collect::<Vec<u64>>());
    }
}
