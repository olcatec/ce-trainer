//! 状態のハッシュ(FNV-1a 64 ビット)。整数だけを決まった順に入れる。

const OFFSET: u64 = 0xcbf2_9ce4_8422_2325;
const PRIME: u64 = 0x0000_0100_0000_01b3;

#[derive(Clone, Debug)]
pub struct Fnv(u64);

impl Default for Fnv {
    fn default() -> Self {
        Fnv(OFFSET)
    }
}

impl Fnv {
    pub fn write_u64(&mut self, value: u64) {
        for byte in value.to_le_bytes() {
            self.0 ^= u64::from(byte);
            self.0 = self.0.wrapping_mul(PRIME);
        }
    }

    pub fn write_bool(&mut self, value: bool) {
        self.write_u64(u64::from(value));
    }

    /// 無いときは 0、あるときは 1 と値を入れる
    pub fn write_opt(&mut self, value: Option<u64>) {
        match value {
            None => self.write_u64(0),
            Some(v) => {
                self.write_u64(1);
                self.write_u64(v);
            }
        }
    }

    pub fn finish(&self) -> u64 {
        self.0
    }

    /// 16 桁の 16 進の文字列
    pub fn hex(&self) -> String {
        format!("{:016x}", self.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn same_input_same_hash() {
        let mut a = Fnv::default();
        let mut b = Fnv::default();
        for h in [&mut a, &mut b] {
            h.write_u64(42);
            h.write_opt(Some(7));
            h.write_opt(None);
        }
        assert_eq!(a.hex(), b.hex());
        assert_eq!(a.hex().len(), 16);
    }

    #[test]
    fn none_differs_from_zero() {
        let mut a = Fnv::default();
        a.write_opt(None);
        let mut b = Fnv::default();
        b.write_opt(Some(0));
        assert_ne!(a.finish(), b.finish());
    }
}
