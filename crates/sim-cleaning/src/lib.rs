//! 機器の外装を面ごとの格子に分け、拭いたセルと作業時間を数える。
#[cfg(target_arch = "wasm32")]
use wasm_bindgen::prelude::*;

/// 1面の状態。座標と半径はセル単位。0 は対象外、1 は通常、2 は重点箇所。
#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
pub struct Surface {
    width: i32,
    height: i32,
    cells: Vec<u8>,
    layers: Vec<u8>,
    previous: Option<(i32, i32, i32)>,
    remaining: u32,
    priority: u32,
    elapsed_ms: u32,
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
impl Surface {
    /// 行優先の対象マスクとセルごとの残りの層数。対象外は0、対象は1〜255層。各辺は1〜512セル。
    #[cfg_attr(target_arch = "wasm32", wasm_bindgen(constructor))]
    pub fn new(
        width: u16,
        height: u16,
        cells: Vec<u8>,
        layers: Vec<u8>,
    ) -> Result<Surface, String> {
        if !(1..=512).contains(&width)
            || !(1..=512).contains(&height)
            || cells.len() != usize::from(width) * usize::from(height)
            || layers.len() != cells.len()
            || cells
                .iter()
                .zip(&layers)
                .any(|(&cell, &layer)| cell > 2 || (cell == 0) != (layer == 0))
            || !cells.iter().any(|&n| n > 0)
        {
            return Err("invalid surface".into());
        }
        Ok(Self {
            width: width.into(),
            height: height.into(),
            remaining: cells.iter().filter(|&&n| n > 0).count() as u32,
            priority: cells.iter().filter(|&&n| n == 2).count() as u32,
            cells,
            layers,
            previous: None,
            elapsed_ms: 0,
        })
    }

    /// 作業可能な時間だけ整数ms進める。
    pub fn advance(&mut self, delta_ms: u32) {
        if self.remaining > 0 {
            self.elapsed_ms = self.elapsed_ms.saturating_add(delta_ms);
        }
    }

    pub fn elapsed_ms(&self) -> u32 {
        self.elapsed_ms
    }
    pub fn remaining(&self) -> u32 {
        self.remaining
    }
    pub fn priority(&self) -> u32 {
        self.priority
    }
    /// 格子の残り層数。0が清拭済みまたは対象外。
    pub fn mask(&self) -> Vec<u8> {
        self.layers.clone()
    }

    /// 仕上げ時に布の中心を寄せる先。単位はセルで、戻り値は行優先の位置（範囲外は -1）。
    /// 補正距離 margin は最大8セル。直接届く汚れがある場合は動かさない。候補を上から行順に調べ、同距離は先着を使う。
    pub fn aim(&self, x: i32, y: i32, radius: u8, margin: u8) -> i32 {
        if x < 0 || y < 0 || x >= self.width || y >= self.height {
            return -1;
        }
        let center = y * self.width + x;
        if self.remaining == 0 || self.cells[center as usize] == 0 {
            return center;
        }
        let r = i32::from(radius);
        let limit = i32::from(margin.min(8));
        let reach = r + limit;
        let mut best = reach * reach + 1;
        let mut goal = (x, y);
        for row in (y - reach).max(0)..=(y + reach).min(self.height - 1) {
            for col in (x - reach).max(0)..=(x + reach).min(self.width - 1) {
                if self.layers[(row * self.width + col) as usize] == 0 {
                    continue;
                }
                let d = (col - x).pow(2) + (row - y).pow(2);
                if d <= r * r {
                    return center;
                }
                if d < best {
                    best = d;
                    goal = (col, row);
                }
            }
        }
        let (dx, dy) = (goal.0 - x, goal.1 - y);
        let steps = dx.abs().max(dy.abs());
        let mut aim = center;
        for step in 1..=steps {
            let (u, v) = (x + dx * step / steps, y + dy * step / steps);
            let index = v * self.width + u;
            if self.cells[index as usize] == 0 {
                return center;
            }
            if aim == center && step <= limit && (goal.0 - u).pow(2) + (goal.1 - v).pow(2) <= r * r
            {
                aim = index;
            }
        }
        aim
    }

    /// 指が離れた場合や別の面に移った場合は線をつながない。
    pub fn lift(&mut self) {
        self.previous = None;
    }

    /// 2点間を1セルずつ補間し、層数が減ったセル数を返す。power は1回で減る層数。
    pub fn wipe(&mut self, x: i32, y: i32, radius: u8, power: u8) -> u32 {
        if x < 0 || y < 0 || x >= self.width || y >= self.height || power == 0 {
            self.lift();
            return 0;
        }
        let r = i32::from(radius);
        let (u, v, _) = self.previous.unwrap_or((x, y, r));
        let steps = (x - u).abs().max((y - v).abs()).max(1);
        let mut changed = 0;
        for i in 1..=steps {
            changed += self.touch(u + (x - u) * i / steps, v + (y - v) * i / steps, r, power);
        }
        changed
    }
}

impl Surface {
    fn touch(&mut self, x: i32, y: i32, r: i32, power: u8) -> u32 {
        // 布がセルに入ったときだけ減らす。留まっている間は入力イベントの数に依存しない。
        let previous = self.previous.replace((x, y, r));
        let mut changed = 0;
        for row in (y - r).max(0)..=(y + r).min(self.height - 1) {
            for col in (x - r).max(0)..=(x + r).min(self.width - 1) {
                let n = (row * self.width + col) as usize;
                if self.layers[n] == 0 || (col - x).pow(2) + (row - y).pow(2) > r * r {
                    continue;
                }
                if previous
                    .is_some_and(|(a, b, old)| (col - a).pow(2) + (row - b).pow(2) <= old * old)
                {
                    continue;
                }
                self.layers[n] = self.layers[n].saturating_sub(power);
                changed += 1;
                if self.layers[n] == 0 {
                    self.remaining -= 1;
                    self.priority -= u32::from(self.cells[n] == 2);
                }
            }
        }
        changed
    }
}

#[cfg(test)]
mod tests {
    use super::Surface;

    #[test]
    fn aim_respects_distance_exclusions_and_layers() {
        let mut s = Surface::new(20, 1, vec![1; 20], vec![1; 20]).unwrap();
        s.wipe(7, 0, 7, 1);
        s.lift();
        assert_eq!(s.aim(0, 0, 10, 4), 0);
        assert_eq!(s.aim(0, 0, 10, 6), 5);
        assert_eq!(s.aim(0, 0, 7, 6), 0);
        assert_eq!(s.aim(0, 0, 7, 8), 8);
        assert_eq!(s.aim(0, 0, 6, 255), 0);
        assert_eq!(s.aim(1, 0, 10, 4), 5);
        assert_eq!(s.aim(7, 0, 10, 4), 7);
        assert_eq!(s.aim(-1, 0, 10, 4), -1);
        assert_eq!(s.remaining(), 5);
        assert_eq!(s.elapsed_ms(), 0);
        let mut gap = Surface::new(6, 1, vec![1, 0, 1, 1, 1, 1], vec![1, 0, 1, 1, 1, 3]).unwrap();
        gap.wipe(0, 0, 4, 1);
        gap.lift();
        assert_eq!(gap.aim(0, 0, 2, 4), 0);
        assert_eq!(gap.aim(0, 0, 2, 8), 0);
        assert_eq!(gap.aim(1, 0, 2, 4), 1);
        let u = gap.aim(2, 0, 2, 4);
        assert_eq!(u, 3);
        gap.wipe(u, 0, 2, 1);
        gap.wipe(u, 0, 2, 1);
        assert_eq!(gap.mask()[5], 2);
    }

    #[test]
    fn wide_cloth_keeps_its_reach_on_a_fine_grid() {
        let mut s = Surface::new(112, 1, vec![1; 112], vec![1; 112]).unwrap();
        assert_eq!(s.wipe(0, 0, 80, 1), 81);
        assert_eq!(s.aim(0, 0, 80, 4), 1);
        assert_eq!(s.wipe(1, 0, 80, 1), 1);
        assert_eq!(s.remaining(), 30);
    }

    #[test]
    fn strokes_count_only_once() {
        let mut s = Surface::new(5, 1, vec![2, 1, 0, 1, 2], vec![1, 1, 0, 1, 1]).unwrap();
        assert_eq!(s.wipe(0, 0, 0, 1), 1);
        assert_eq!(s.wipe(0, 0, 0, 1), 0);
        assert_eq!(s.priority(), 1);
        s.advance(105);
        assert_eq!(s.wipe(4, 0, 0, 1), 3);
        s.advance(5);
        assert_eq!((s.remaining(), s.priority(), s.elapsed_ms()), (0, 0, 105));
    }

    #[test]
    fn layers_only_count_on_entry_and_clear_priority_at_zero() {
        let mut s =
            Surface::new(7, 1, vec![0, 0, 2, 0, 0, 0, 0], vec![0, 0, 5, 0, 0, 0, 0]).unwrap();
        assert_eq!(s.wipe(1, 0, 1, 2), 1);
        for _ in 0..20 {
            assert_eq!(s.wipe(2, 0, 1, 2), 0);
        }
        assert_eq!((s.mask()[2], s.priority(), s.remaining()), (3, 1, 1));
        s.wipe(6, 0, 1, 2);
        s.wipe(2, 0, 1, 2);
        assert_eq!(s.mask()[2], 1);
        s.lift();
        s.wipe(2, 0, 1, 3);
        assert_eq!((s.mask()[2], s.priority(), s.remaining()), (0, 0, 0));
    }

    #[test]
    fn continuous_drag_is_independent_of_event_count() {
        fn run(events: &[i32], power: u8) -> Vec<u8> {
            let mut s = Surface::new(16, 1, vec![1; 16], vec![5; 16]).unwrap();
            for &x in events {
                s.wipe(x, 0, 2, power);
            }
            s.mask()
        }
        assert_eq!(
            run(&[0, 15, 0], 2),
            run(&[0, 1, 4, 5, 11, 15, 15, 10, 3, 0], 2)
        );
        assert_eq!(run(&[0, 15], 3), vec![2; 16]);
        assert_eq!(run(&[0, 15], 1), vec![4; 16]);
        assert!(Surface::new(2, 1, vec![1, 0], vec![0, 1]).is_err());
        assert!(Surface::new(1, 1, vec![1], vec![]).is_err());
    }

    #[test]
    fn no_bridge_after_lift_or_miss() {
        let mut s = Surface::new(5, 1, vec![1; 5], vec![1; 5]).unwrap();
        s.wipe(0, 0, 0, 1);
        s.lift();
        s.wipe(4, 0, 0, 1);
        s.wipe(-1, 0, 1, 1);
        s.wipe(2, 0, 0, 1);
        assert_eq!(s.mask(), vec![0, 1, 0, 1, 0]);
    }

    #[test]
    fn replay_is_stable() {
        fn run() -> Vec<u8> {
            let mut s = Surface::new(10, 10, vec![1; 100], vec![1; 100]).unwrap();
            for (x, y) in [(0, 0), (9, 0), (9, 9)] {
                s.wipe(x, y, 1, 1);
            }
            assert_eq!(s.remaining(), 64);
            s.mask()
        }
        assert_eq!(run(), run());
        assert!(Surface::new(1, 1, vec![0], vec![0]).is_err());
        assert!(Surface::new(513, 1, vec![], vec![]).is_err());
    }
}
