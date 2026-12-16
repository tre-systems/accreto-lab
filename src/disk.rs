//! A stratified draw of the unevolved disk in Fogg & Nelson (2005), Table 1.
//! This sample is independent of the giant migration controls.
use wasm_bindgen::prelude::*;

pub(crate) struct Pcg(u64);

impl Pcg {
    // PCG XSH RR 64/32, stream 54. The open interval keeps log(u) finite.
    pub(crate) fn new(seed: u32) -> Self {
        let mut rng = Self(109 + u64::from(seed));
        rng.word();
        rng
    }

    fn word(&mut self) -> u32 {
        let old = self.0;
        self.0 = old.wrapping_mul(6364136223846793005).wrapping_add(109);
        let x = (((old >> 18) ^ old) >> 27) as u32;
        x.rotate_right((old >> 59) as u32)
    }

    pub(crate) fn uniform(&mut self) -> f64 {
        (f64::from(self.word()) + 0.5) / 4294967296.
    }
    fn rayleigh(&mut self, rms: f64) -> f64 {
        rms * (-self.uniform().ln()).sqrt()
    }
}

/// Class, Earth masses, AU, e, i°, Ω°, ω°, mean anomaly°. No giant at this stage.
#[wasm_bindgen]
pub fn initial_disk(seed: u32) -> Vec<f64> {
    let mut rng = Pcg::new(seed);
    // The printed total of 4,278 disagrees with the zones. Their 4,728
    // super-planetesimals reproduce the tabulated masses.
    let mut result = Vec::with_capacity(4803 * 8);
    for (class, n, m, inner, outer) in [
        (0., 66, 0.025, 0.4_f64, 2.7_f64),
        (1., 3336, 0.0025, 0.4, 2.7),
        (2., 9, 0.1, 2.7, 4.),
        (3., 1392, 0.01, 2.7, 4.),
    ] {
        for _ in 0..n {
            // Annular mass for Σ ∝ a^(-3/2) is uniform in sqrt(a).
            let root = inner.sqrt() + (outer.sqrt() - inner.sqrt()) * rng.uniform();
            result.extend([
                class,
                m,
                root * root,
                rng.rayleigh(0.01),
                rng.rayleigh(0.005).to_degrees(),
                rng.uniform() * 360.,
                rng.uniform() * 360.,
                rng.uniform() * 360.,
            ]);
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stream_matches_pcg_reference_sequence() {
        let mut rng = Pcg::new(42);
        for expected in [0xa15c02b7, 0x7b47f409, 0xba1d3330, 0x83d2f293] {
            assert_eq!(rng.word(), expected);
        }
    }
    #[test]
    fn table_one_masses_and_rms() {
        let sample = initial_disk(2005);
        assert_eq!(sample, initial_disk(2005));
        assert_ne!(sample, initial_disk(2006));
        let mut counts = [0; 4];
        let (mut mass, mut e2, mut i2) = (0., 0., 0.);
        for row in sample.as_chunks::<8>().0 {
            let [class, m, a, e, i, ..] = *row;
            counts[class as usize] += 1;
            assert!(if class < 2. {
                (0.4..2.7).contains(&a)
            } else {
                (2.7..4.).contains(&a)
            });
            assert!(row[5..].iter().all(|x| (0.0..360.).contains(x)));
            mass += m;
            e2 += e * e;
            i2 += i.to_radians().powi(2);
        }
        assert_eq!(counts, [66, 3336, 9, 1392]);
        let n = (sample.len() / 8) as f64;
        assert_eq!(n, 4803.);
        assert!((mass - 24.81).abs() < 1e-10);
        assert!(((e2 / n).sqrt() - 0.01).abs() < 0.0005);
        assert!(((i2 / n).sqrt() - 0.005).abs() < 0.00025);
    }
}
