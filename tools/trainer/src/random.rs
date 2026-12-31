//! A small seeded generator (splitmix64), so that a seed names one training run for ever.

#[derive(Clone)]
pub struct Random(u64);

impl Random {
    pub fn new(seed: u64) -> Self {
        Random(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) ^ 0xD1B5_4A32_D192_ED03)
    }

    #[inline]
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    /// A whole number from 0 up to, not including, `limit`.
    #[inline]
    pub fn below(&mut self, limit: usize) -> usize {
        (((self.next() >> 32) * limit as u64) >> 32) as usize
    }

    /// A fraction from 0 up to, not including, 1.
    #[inline]
    pub fn fraction(&mut self) -> f32 {
        (self.next() >> 40) as f32 / 16_777_216.0
    }

    /// Bell-curve noise with mean 0 and standard deviation 1.
    pub fn normal(&mut self) -> f64 {
        let scale = 9_007_199_254_740_992.0;
        let a = (self.next() >> 11) as f64 / scale + 1e-12;
        let b = (self.next() >> 11) as f64 / scale;
        (-2.0 * a.ln()).sqrt() * (std::f64::consts::TAU * b).cos()
    }

    /// Gumbel noise: added to every option's value, it makes the best option the likeliest choice
    /// rather than the certain one.
    pub fn gumbel(&mut self) -> f32 {
        -(-(self.fraction().max(1e-7)).ln()).ln()
    }
}
