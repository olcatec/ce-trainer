//! 呼吸ごとのゆらぎ(2026-12-15 オーナー決定: 実際の症例のように、呼吸ごとに 1 回換気量などが多少変わる)。
//! 4 つの一様乱数の和で、真ん中に集まる形(正規分布に近い)のゆらぎを、整数の千分率で引く。
//! 判定に使う値が乱数で決まっても、seed が同じなら同じ結果になる(リプレイが再現する)

use crate::rng::Rng;

/// 一様乱数 4 つの和の標準偏差(千分率の 1 つあたり ±1000 のとき)。√(4/3) × 1000
const SUM4_SD: i64 = 1155;

/// 変動係数 `cv_permil`(千分率)のゆらぎを引く(千分率。変動係数の 2.5 倍で止める)。
/// 幅が 0 なら、乱数を引かずに 0(幅 0 は「乱数に依らない」ことを保つ)
pub fn gauss_permil(rng: &mut Rng, cv_permil: u32) -> i32 {
    // 小さい側も大きい側と同じく、変動係数の 2.5 倍で止める
    gauss_floor_permil(rng, cv_permil, i64::from(cv_permil) * 5 / 2)
}

/// `gauss_permil` と同じゆらぎを、小さい側だけ `floor_permil`(千分率)で止める
/// (努力の強さ: 弱い側に大きく振れると、トリガーに届かない努力が実際より多くなるため)
pub fn gauss_floor_permil(rng: &mut Rng, cv_permil: u32, floor_permil: i64) -> i32 {
    if cv_permil == 0 {
        return 0;
    }
    let sum: i64 = (0..4).map(|_| i64::from(rng.below(2001)) - 1000).sum();
    let cv = i64::from(cv_permil);
    let jitter = (cv * sum / SUM4_SD).clamp(-floor_permil.min(cv * 5 / 2), cv * 5 / 2);
    i32::try_from(jitter).unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn zero_width_draws_nothing() {
        let mut a = Rng::new(1);
        let mut b = Rng::new(1);
        assert_eq!(gauss_permil(&mut a, 0), 0);
        assert_eq!(a.next_u32(), b.next_u32());
    }

    #[test]
    fn spread_matches_the_coefficient_of_variation() {
        let mut rng = Rng::new(42);
        let draws: Vec<f64> = (0..20_000)
            .map(|_| f64::from(gauss_permil(&mut rng, 150)))
            .collect();
        let mean = draws.iter().sum::<f64>() / draws.len() as f64;
        let sd =
            (draws.iter().map(|d| (d - mean).powi(2)).sum::<f64>() / draws.len() as f64).sqrt();
        assert!(mean.abs() < 5.0, "平均 {mean}");
        assert!((140.0..160.0).contains(&sd), "標準偏差 {sd}");
        assert!(draws.iter().all(|d| d.abs() <= 375.0));
    }
}
