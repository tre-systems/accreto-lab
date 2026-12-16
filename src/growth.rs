//! Independent statistical benchmark, NOT a shortcut in the N-body solver.
//! Thommes, Duncan & Levison (2003), equations 7–9 and 25, with discrete
//! packets from the Fogg–Nelson disk. No Table 2 data enter the calculation.
use super::{
    G,
    disk::{Pcg, initial_disk},
    solids::{EARTH, SINK, drag_k, gas_fraction, radius},
};
use std::f64::consts::TAU;
use wasm_bindgen::prelude::*;

#[derive(Clone, Copy)]
struct Core {
    id: usize,
    a: f64,
    m: f64,
    ice: f64,
}
#[derive(Clone, Copy)]
struct Packet {
    id: usize,
    a: f64,
    e: f64,
    m: f64,
    icy: bool,
    optical_depth: f64,
}
#[derive(Clone, Copy, Default)]
struct Rate {
    e: f64,
    hazard: f64,
}
impl Core {
    fn width(&self) -> f64 {
        8. * self.a * (self.m * EARTH / 3.).cbrt()
    }
    fn rate(&self, density: f64) -> Rate {
        let omega = (G / self.a.powi(3)).sqrt();
        let area = TAU * self.a * self.width();
        let gas_time = 1. / (drag_k(self.a, 0., density) * self.a * omega);
        // Equate the stirring and damping times with one embryo per annulus.
        let e =
            (40. * self.a.powi(2) * omega * (self.m * EARTH).powi(2) * gas_time / area).powf(0.2);
        // Divide equation 7 by the mass of planetesimals in the annulus.
        let hazard = 3. * TAU * G.sqrt() * (self.m * EARTH) * radius(self.m, self.ice)
            / (area * self.a.sqrt() * e * e);
        Rate { e, hazard }
    }
}

impl Packet {
    fn drift(&mut self, dt: f64, rate: Rate) {
        let density = if self.icy { 2. } else { 3. };
        let k = drag_k(self.a, 0., density) * (G / self.a).sqrt();
        // The equilibrium assumption applies in feeding zones only.
        self.e = if rate.e > 0. {
            rate.e
        } else {
            self.e / (1. + self.e * dt * k)
        };
        let e2 = self.e * self.e;
        let eta = 1. - gas_fraction(self.a);
        let speed = 2. * self.a * k * (0.75 * e2 + eta * eta).sqrt() * (eta + (1. + 1. / 32.) * e2);
        // For cold circular material and small eta, da/dt scales as a^(-5/4).
        // Step in a^(9/4) to handle rapid inspiral near the inner boundary.
        self.a *= (1. - 2.25 * dt * speed / self.a).max(0.).powf(4. / 9.);
    }
}

#[wasm_bindgen]
pub struct Growth {
    cores: Vec<Core>,
    packets: Vec<Packet>,
    time: f64,
    gain: f64,
    events: Vec<f64>,
}

#[wasm_bindgen]
impl Growth {
    #[wasm_bindgen(constructor)]
    pub fn new(seed: u32) -> Growth {
        let mut rng = Pcg::new(seed ^ 0xa8ce_77ed);
        let mut cores = Vec::new();
        let mut packets = Vec::new();
        for (idx, &[c, m, a, e, ..]) in initial_disk(seed).as_chunks::<8>().0.iter().enumerate() {
            let id = idx + 1;
            let icy = c >= 2.;
            if c == 1. || c == 3. {
                packets.push(Packet {
                    id,
                    m,
                    a,
                    e,
                    icy,
                    optical_depth: -rng.uniform().ln(),
                });
            } else {
                cores.push(Core {
                    id,
                    m,
                    a,
                    ice: if icy { m } else { 0. },
                });
            }
        }
        cores.sort_by(|p, q| p.a.total_cmp(&q.a));
        Growth {
            cores,
            packets,
            time: 0.,
            gain: 0.,
            events: Vec::new(),
        }
    }
    pub fn advance(&mut self, target: f64, dt: f64) -> Result<(), String> {
        if !(self.time..=3e6).contains(&target) || !(25.0..=2000.).contains(&dt) {
            return Err("Invalid statistical interval.".into());
        }
        while self.time < target {
            let step = dt.min(target - self.time);
            self.step(step);
            self.time += step;
        }
        Ok(())
    }
    pub fn gain(&self) -> f64 {
        self.gain
    }
    pub fn drain(&mut self) -> Vec<f64> {
        std::mem::take(&mut self.events)
    }
    // ID, original class, mass, ice mass and semi-major axis. No orbital phase.
    pub fn rows(&self) -> Vec<f64> {
        let mut data = Vec::with_capacity(5 * (self.cores.len() + self.packets.len()));
        for p in &self.cores {
            data.extend([
                p.id as f64,
                if p.id <= 66 { 0. } else { 2. },
                p.m,
                p.ice,
                p.a,
            ]);
        }
        for p in &self.packets {
            data.extend([
                p.id as f64,
                if p.icy { 3. } else { 1. },
                p.m,
                if p.icy { p.m } else { 0. },
                p.a,
            ]);
        }
        data
    }
}

impl Growth {
    fn step(&mut self, dt: f64) {
        // Rates stay frozen over the step. Test the two radially adjacent
        // cores, giving priority to the nearer eligible one. Removal is discrete and seeded.
        let rates: Vec<_> = self
            .cores
            .iter()
            .map(|p| (p.width() * 0.5, [p.rate(3.), p.rate(2.)]))
            .collect();
        let mut gained = vec![[0., 0.]; self.cores.len()];
        let cores = &self.cores;
        self.packets.retain_mut(|p| {
            let idx = cores.partition_point(|c| c.a < p.a);
            let nearest = [idx.checked_sub(1), (idx < cores.len()).then_some(idx)]
                .into_iter()
                .flatten()
                .filter(|&j| (cores[j].a - p.a).abs() <= rates[j].0)
                .min_by(|&j, &k| {
                    (cores[j].a - p.a)
                        .abs()
                        .total_cmp(&(cores[k].a - p.a).abs())
                });
            let rate = nearest.map_or(Rate::default(), |j| rates[j].1[p.icy as usize]);
            p.optical_depth -= dt * rate.hazard;
            p.drift(dt, rate);
            let ice = if p.icy { p.m } else { 0. };
            let receiver = if p.a <= SINK {
                self.gain += p.m;
                0
            } else if let Some(j) = nearest
                && p.optical_depth <= 0.
            {
                gained[j][0] += p.m;
                gained[j][1] += ice;
                cores[j].id
            } else {
                return true;
            };
            self.events
                .extend([self.time + dt, receiver as f64, p.id as f64, p.m, ice]);
            false
        });
        for (c, [mass, ice]) in self.cores.iter_mut().zip(gained) {
            c.m += mass;
            c.ice += ice;
        }
    }
}
