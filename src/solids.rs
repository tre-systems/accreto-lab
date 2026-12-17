//! Pre-giant solids disk. Star-relative positions and velocities in AU and years.
//! Masses here are in Earth masses. The host evolves through the inner sink.
use super::{G, disk::initial_disk};
use glam::DVec3;
use std::f64::consts::PI;
use wasm_bindgen::prelude::*;
mod hybrid;

pub(crate) const EARTH: f64 = 3.0034896e-6;
const MASS_G: f64 = 5.9722e27;
const AU_CM: f64 = 1.495978707e13;
pub(crate) const PL: f64 = 1e6 / AU_CM;
pub(crate) const SINK: f64 = 0.1;
const WIDTH: usize = 10;

pub(crate) fn radius(m: f64, ice: f64) -> f64 {
    let volume = MASS_G * ((m - ice) / 3. + ice / 2.);
    (0.75 * volume / PI).cbrt() / AU_CM
}

// Eqs. 3, 8 and 9. Return the quadratic drag coefficient in inverse AU.
// A tracer represents many 10 km planetesimals. Its swarm mass never enters here.
pub(crate) fn drag_k(r: f64, z: f64, density: f64) -> f64 {
    let root = r.sqrt().sqrt();
    let h = 0.045 * r * root;
    let gas = 2.8e-9 * root / (r * r * r) * (-(z / h).powi(2)).exp();
    3. * gas / (8. * density * PL)
}
pub(crate) fn gas_fraction(r: f64) -> f64 {
    (1. - 0.0038 * r.sqrt()).max(0.).sqrt()
}

#[derive(Clone, Copy, Debug)]
struct Solid {
    id: u32,
    class: u8,
    m: f64,
    ice: f64,
    r: DVec3,
    v: DVec3,
    size: f64,
}
impl Solid {
    fn tracer(self) -> bool {
        self.class % 2 == 1
    }
    fn read(row: &[f64; WIDTH]) -> Result<Self, String> {
        let [id, c, m, ice, ..] = *row;
        if !row.iter().all(|x| x.is_finite())
            || !(1.0..=4803.).contains(&id)
            || id.fract() != 0.
            || !(0.0..=3.).contains(&c)
            || c.fract() != 0.
            || m <= 0.
            || !(0.0..=m).contains(&ice)
        {
            return Err("Invalid disk row.".into());
        }
        let mut p = Self {
            id: id as u32,
            class: c as u8,
            m,
            ice,
            r: DVec3::from_slice(&row[4..7]),
            v: DVec3::from_slice(&row[7..]),
            size: radius(m, ice),
        };
        if p.tracer() {
            p.size = PL;
        }
        Ok(p)
    }
    fn row(self) -> [f64; WIDTH] {
        [
            self.id as f64,
            self.class as f64,
            self.m,
            self.ice,
            self.r.x,
            self.r.y,
            self.r.z,
            self.v.x,
            self.v.y,
            self.v.z,
        ]
    }
    // An eccentric orbit can cross the sink twice in one outer drift
    // even when it starts beyond 0.25 AU at a modest speed. Test the
    // radial kinetic energy at a guard radius using angular momentum
    // and vis-viva. The guard selects substeps, never a removal.
    fn needs_substeps(&self, r: f64, mu: f64) -> bool {
        let v2 = self.v.length_squared();
        let guard = 1.2 * SINK;
        r < 0.25
            || v2 * r > 1.5 * mu
            || self.r.cross(self.v).length_squared()
                <= guard * guard * (v2 + 2. * mu * (1. / guard - 1. / r))
    }
    fn drag(&mut self, mu: f64, dt: f64) {
        if !self.tracer() {
            return;
        }
        let r = self.r.x.hypot(self.r.y);
        if r < 1e-10 {
            return;
        }
        let gas = DVec3::new(-self.r.y, self.r.x, 0.) * (gas_fraction(r) * (mu / r).sqrt() / r);
        let u = self.v - gas;
        let k = drag_k(r, self.r.z, if self.class == 1 { 3. } else { 2. });
        let w = dt * k * u.length();
        self.v -= u * (w / (1. + w));
    }
}

// Elliptic Kepler drift with the eccentric anomaly increment as the unknown.
// Unbound trajectories use the same f,g solution in universal variables.
fn kepler(p: &mut Solid, mu: f64, dt: f64) -> Result<(), String> {
    let r = p.r.length();
    let alpha = 2. / r - p.v.length_squared() / mu;
    let sqrt_mu = mu.sqrt();
    let rv = p.r.dot(p.v) / sqrt_mu;
    let goal = dt * sqrt_mu;
    let mut x = goal / r;
    let root = alpha.abs().sqrt();
    for _ in 0..20 {
        let z = alpha * x * x;
        let (c, s) = if z.abs() < 1e-4 {
            (
                x * x * (0.5 - z * (1. / 24. - z * (1. / 720. - z / 40320.))),
                x * x * x * (1. / 6. - z * (1. / 120. - z * (1. / 5040. - z / 362880.))),
            )
        } else if z > 0. {
            let (sn, cs) = (root * x).sin_cos();
            ((1. - cs) / alpha, (x - sn / root) / alpha)
        } else {
            (
                ((root * x).cosh() - 1.) / (-alpha),
                (x - (root * x).sinh() / root) / alpha,
            )
        };
        let residual = r * x + rv * c + (1. - alpha * r) * s - goal;
        let end = r + rv * (x - alpha * s) + (1. - alpha * r) * c;
        if residual.abs() <= 8. * f64::EPSILON * goal {
            let pos = p.r * (1. - c / r) + p.v * (dt - s / sqrt_mu);
            p.v = p.r * (sqrt_mu * (alpha * s - x) / (r * end)) + p.v * (1. - c / end);
            p.r = pos;
            return Ok(());
        }
        x -= residual / end;
    }
    Err("Kepler drift did not converge. Reduce the step.".into())
}

/// Convert the Table 1 mean anomalies to osculating star-relative Cartesian rows.
#[wasm_bindgen]
pub fn disk_state(seed: u32) -> Vec<f64> {
    let data = initial_disk(seed);
    let mut out = Vec::with_capacity(4803 * WIDTH);
    for (j, &[class, m, a, e, inc, node, peri, mean]) in data.as_chunks::<8>().0.iter().enumerate()
    {
        let (si, ci) = inc.to_radians().sin_cos();
        let (sn, cn) = node.to_radians().sin_cos();
        let (sw, cw) = peri.to_radians().sin_cos();
        let x = DVec3::new(cn, sn, 0.);
        let y = DVec3::new(-sn * ci, cn * ci, si);
        let u = cw * x + sw * y;
        let v = cw * y - sw * x;
        let mean = mean.to_radians();
        let mut anomaly = mean;
        for _ in 0..6 {
            anomaly -= (anomaly - e * anomaly.sin() - mean) / (1. - e * anomaly.cos());
        }
        let (s, c) = anomaly.sin_cos();
        let b = (1. - e * e).sqrt();
        let r = a * ((c - e) * u + b * s * v);
        let velocity = (G * (1. + m * EARTH) / a).sqrt() / (1. - e * c) * (-s * u + b * c * v);
        out.extend([j as f64 + 1., class, m, if class >= 2. { m } else { 0. }]);
        out.extend(r.to_array());
        out.extend(velocity.to_array());
    }
    out
}

// Embryos occupy the first n entries. The other bodies have no mutual
// gravity or collisions. Compute pair forces symmetrically and retain host recoil.
fn accelerations(b: &[Solid], n: usize, a: &mut [DVec3], cap: f64, refine: f64, mu: f64) -> f64 {
    let mut host = DVec3::ZERO;
    let mut step2 = cap * cap;
    a.fill(DVec3::ZERO);
    for p in b {
        let r2 = p.r.length_squared();
        let r = r2.sqrt();
        host += p.r * (G * EARTH * p.m / (r * r2));
        if p.needs_substeps(r, mu) {
            step2 = step2.min((0.15 * refine).powi(2) * r2 / p.v.length_squared().max(mu / r));
        }
    }
    for i in 0..n {
        let p = b[i];
        for j in i + 1..b.len() {
            let q = b[j];
            let d = q.r - p.r;
            let r2 = d.length_squared();
            let r3 = r2 * r2.sqrt();
            let f = d * (G * EARTH / r3);
            a[i] += q.m * f;
            a[j] -= p.m * f;
            // Resolve fast transits and the pair's dynamical time. Tighten
            // inside the Hill sphere even if the encounter is nearly co-moving.
            let gm = G * EARTH * (p.m + q.m);
            let v2 = p.v.distance_squared(q.v);
            let mut fraction = 0.20;
            if r2 < 0.01 && 3. * r3 * mu < gm * p.r.length().powi(3) {
                fraction = 0.035;
            }
            let scale = (fraction * refine) * (fraction * refine);
            if r2 * scale < step2 * v2 {
                step2 = r2 * scale / v2;
            }
            if r3 * scale < step2 * gm {
                step2 = r3 * scale / gm;
            }
        }
    }
    for x in a {
        *x -= host;
    }
    step2.sqrt()
}

fn drift(b: &mut [Solid], a: &[DVec3], mu: f64, dt: f64, drag: bool) -> Result<(), String> {
    for (p, k) in b.iter_mut().zip(a) {
        if drag {
            p.drag(mu, 0.5 * dt);
        }
        p.v += 0.5 * dt * k;
        kepler(p, mu, dt)?;
    }
    Ok(())
}

#[derive(Clone, Copy)]
struct Pair(usize, usize); // i == j for stellar removal
impl Pair {
    fn relative(self, b: &[Solid]) -> (DVec3, DVec3, f64) {
        let Self(i, j) = self;
        if i == j {
            (b[i].r, b[i].v, SINK)
        } else {
            (b[i].r - b[j].r, b[i].v - b[j].v, b[i].size + b[j].size)
        }
    }
    fn gap(self, b: &[Solid]) -> f64 {
        let (r, _, s) = self.relative(b);
        r.length() - s
    }
    fn slope(self, b: &[Solid]) -> f64 {
        let (r, v, _) = self.relative(b);
        r.dot(v)
    }
}

#[wasm_bindgen]
pub struct Solids {
    b: Vec<Solid>,
    n: usize,
    time: f64,
    carry: f64,
    gain: f64,
    drag: bool,
    accrete: bool,
    events: Vec<f64>,
    steps: u32,
    a: Vec<DVec3>,
    trial: Vec<Solid>,
    next_a: Vec<DVec3>,
    forces_cached: bool,
    jumps: Option<[f64; 4]>,
}

#[wasm_bindgen]
impl Solids {
    #[wasm_bindgen(constructor)]
    pub fn new(
        rows: &[f64],
        epoch: f64,
        gain: f64,
        drag: bool,
        accrete: bool,
    ) -> Result<Solids, String> {
        if !rows.len().is_multiple_of(WIDTH)
            || rows.len() > 4803 * WIDTH
            || !(0.0..=3e6).contains(&epoch)
            || !(0.0..=25.).contains(&gain)
        {
            return Err("Invalid disk state or epoch.".into());
        }
        let mut ids = [false; 4804];
        let mut b = Vec::new();
        for row in rows.as_chunks::<WIDTH>().0 {
            let p = Solid::read(row)?;
            if ids[p.id as usize] || p.r.length() < 1e-8 {
                return Err("Repeated ID or invalid position.".into());
            }
            ids[p.id as usize] = true;
            b.push(p);
        }
        b.sort_by_key(|p| p.tracer());
        let n = b.partition_point(|p| !p.tracer());
        if n > 75 {
            return Err("At most 75 protoplanets.".into());
        }
        let a = vec![DVec3::ZERO; b.len()];
        let mut s = Self {
            trial: b.clone(),
            b,
            n,
            time: epoch,
            carry: 0.,
            gain,
            drag,
            accrete,
            steps: 0,
            events: Vec::new(),
            next_a: a.clone(),
            forces_cached: false,
            jumps: None,
            a,
        };
        s.resolve_overlaps();
        Ok(s)
    }
    pub fn rows(&self) -> Vec<f64> {
        self.b.iter().flat_map(|p| p.row()).collect()
    }
    pub fn time(&self) -> f64 {
        self.time
    }
    pub fn gain(&self) -> f64 {
        self.gain
    }
    pub fn clock_error(&self) -> f64 {
        self.carry
    }
    pub fn restore_clock(&mut self, carry: f64) -> Result<(), String> {
        if !carry.is_finite() || carry.abs() > self.time * f64::EPSILON {
            return Err("Invalid checkpoint clock correction.".into());
        }
        self.carry = carry;
        Ok(())
    }
    pub fn steps(&self) -> u32 {
        self.steps
    }
    pub fn drain(&mut self) -> Vec<f64> {
        std::mem::take(&mut self.events)
    }
    /// Internal translational energy and barycentric orbital angular
    /// momentum in Earth masses, AU and years. Excludes packet-packet
    /// potentials and the binding energy and spin within each solid.
    pub fn orbital_budget(&self) -> Vec<f64> {
        self.totals().to_vec()
    }
    pub fn track_transfers(&mut self) {
        self.jumps.get_or_insert([0.; 4]);
    }
    pub fn transfer_budget(&self) -> Vec<f64> {
        self.jumps.unwrap_or_default().to_vec()
    }
    pub fn advance(&mut self, target: f64, days: f64, limit: u32) -> Result<f64, String> {
        if !(self.time..=3e6).contains(&target) || !(0.125..=8.).contains(&days) || limit == 0 {
            return Err("Check the target epoch and step (0.125 to 8 days).".into());
        }
        self.forces_cached = false;
        let cap = days / 365.25;
        let refine = (days / 8.).sqrt();
        for _ in 0..limit {
            if self.time >= target {
                break;
            }
            let mu = G * (1. + EARTH * self.gain);
            let remaining = target - self.time + self.carry;
            let mut dt =
                accelerations(&self.b, self.n, &mut self.a, cap, refine, mu).min(remaining);
            if dt < 1e-15 || self.time + dt <= self.time {
                return Err("Disk step below time resolution.".into());
            }
            self.attempt(mu, dt)?;
            let mut first = None;
            for pair in self.candidates() {
                let mut hi = dt;
                if pair.gap(&self.trial) > 0. {
                    if pair.slope(&self.b) >= 0. || pair.slope(&self.trial) < 0. {
                        continue;
                    }
                    hi = self.bisect(pair, hi, mu, true)?;
                    if pair.gap(&self.trial) > 0. {
                        self.attempt(mu, dt)?;
                        continue;
                    }
                }
                let hit = self.bisect(pair, hi, mu, false)?;
                if first.is_none_or(|(t, _)| hit < t) {
                    first = Some((hit, pair));
                }
                self.attempt(mu, dt)?;
            }
            if let Some((hit, _)) = first {
                dt = hit;
                self.attempt(mu, dt)?;
            }
            if self
                .trial
                .iter()
                .any(|p| !p.r.is_finite() || !p.v.is_finite())
            {
                return Err("Non-finite disk state. Reduce the step.".into());
            }
            let next = self.time + (dt - self.carry);
            self.carry = (next - self.time) - (dt - self.carry);
            self.time = next;
            if dt == remaining {
                self.time = target;
                self.carry = 0.;
            }
            std::mem::swap(&mut self.b, &mut self.trial);
            self.steps = self.steps.checked_add(1).ok_or("Step counter exhausted.")?;
            if let Some((_, pair)) = first {
                self.merge(pair);
                self.resolve_overlaps();
            }
        }
        Ok(self.time)
    }
}

impl Solids {
    fn attempt(&mut self, mu: f64, dt: f64) -> Result<(), String> {
        self.trial.clone_from(&self.b);
        drift(&mut self.trial, &self.a, mu, dt, self.drag)?;
        accelerations(&self.trial, self.n, &mut self.next_a, 0., 1., mu);
        for (p, k) in self.trial.iter_mut().zip(&self.next_a) {
            p.v += 0.5 * dt * k;
            if self.drag {
                p.drag(mu, 0.5 * dt);
            }
        }
        Ok(())
    }
    fn bisect(&mut self, pair: Pair, mut hi: f64, mu: f64, minimum: bool) -> Result<f64, String> {
        let mut lo = 0.;
        for _ in 0..48 {
            let mid = 0.5 * (lo + hi);
            self.attempt(mu, mid)?;
            let reached = if minimum {
                pair.slope(&self.trial) >= 0.
            } else {
                pair.gap(&self.trial) <= 0.
            };
            if reached {
                hi = mid;
            } else {
                lo = mid;
            }
            if hi - lo < 1e-14 {
                break;
            }
        }
        self.attempt(mu, hi)?;
        Ok(hi)
    }
    fn candidates(&self) -> Vec<Pair> {
        let mut pairs = Vec::new();
        for (i, p) in self.b.iter().enumerate() {
            if p.r.length_squared() < (1.5 * SINK).powi(2) {
                pairs.push(Pair(i, i));
            }
            if self.accrete && i < self.n {
                for (j, q) in self.b.iter().enumerate().skip(i + 1) {
                    if p.r.distance_squared(q.r) < (1.5 * (p.size + q.size)).powi(2) {
                        pairs.push(Pair(i, j));
                    }
                }
            }
        }
        pairs
    }
    fn resolve_overlaps(&mut self) {
        while let Some(pair) = self.candidates().into_iter().find(|p| p.gap(&self.b) <= 0.) {
            self.merge(pair);
        }
    }
    fn totals(&self) -> [f64; 4] {
        let star = 1. / EARTH + self.gain;
        let mut mass = star;
        let mut mr = DVec3::ZERO;
        let mut momentum = DVec3::ZERO;
        let mut angular = DVec3::ZERO;
        let mut energy = 0.;
        for (i, p) in self.b.iter().enumerate() {
            mass += p.m;
            mr += p.m * p.r;
            momentum += p.m * p.v;
            angular += p.m * p.r.cross(p.v);
            energy += p.m * (0.5 * p.v.length_squared() - G * EARTH * star / p.r.length());
            if i < self.n {
                for q in &self.b[i + 1..] {
                    energy -= G * EARTH * p.m * q.m / p.r.distance(q.r);
                }
            }
        }
        angular -= mr.cross(momentum) / mass;
        energy -= 0.5 * momentum.length_squared() / mass;
        [energy, angular.x, angular.y, angular.z]
    }
    fn merge(&mut self, Pair(i, j): Pair) {
        let before = self.jumps.map(|_| self.totals());
        let p = self.b[i];
        let q = self.b[j];
        // Log epoch, surviving ID (0 = host), absorbed ID, transferred mass,
        // remnant mass, ice transferred, impact distance and relative speed.
        if i == j {
            self.gain += p.m;
            let weight = p.m / (1. / EARTH + self.gain);
            for body in &mut self.b {
                body.r -= p.r * weight;
                body.v -= p.v * weight;
            }
            self.events.extend([
                self.time,
                0.,
                p.id as f64,
                p.m,
                1. / EARTH + self.gain,
                p.ice,
                p.r.length(),
                p.v.length(),
            ]);
        } else {
            let m = p.m + q.m;
            let ice = p.ice + q.ice;
            self.b[i] = Solid {
                m,
                ice,
                r: (p.m * p.r + q.m * q.r) / m,
                v: (p.m * p.v + q.m * q.v) / m,
                size: radius(m, ice),
                ..p
            };
            self.events.extend([
                self.time,
                p.id as f64,
                q.id as f64,
                q.m,
                m,
                q.ice,
                p.r.distance(q.r),
                p.v.distance(q.v),
            ]);
        }
        self.b.remove(j);
        if j < self.n {
            self.n -= 1;
        }
        self.a.pop();
        self.next_a.pop();
        if let Some(start) = before {
            let end = self.totals();
            if let Some(total) = &mut self.jumps {
                for k in 0..4 {
                    total[k] += end[k] - start[k];
                }
            }
        }
    }
}

#[cfg(test)]
mod drag_tests {
    use super::*;

    #[test]
    fn frozen_drag_matches_area_over_mass_at_altitude() {
        let year = 365.25 * 86400.;
        for (class, density, packet) in [(1, 3., 0.0025), (3, 2., 0.01)] {
            for a in [0.4_f64, 1., 3.] {
                for height in [0_f64, 1., 2.] {
                    let h = 0.045 * a.powf(1.25);
                    let rho = 3.
                        * 2e-9
                        * (160. / 240.)
                        * (7. / 10.)
                        * a.powf(-2.75)
                        * (-height * height).exp();
                    let velocity = (G / a).sqrt();
                    let gas = (1. - 2. * 0.0019 * a.sqrt()).sqrt() * velocity;
                    let initial = DVec3::new(0.2, velocity, -0.05);
                    let relative = initial - DVec3::Y * gas;
                    let physical_mass = 4. / 3. * PI * 1e18 * density;
                    let rate =
                        0.5 * PI * 1e12 * rho * relative.length() * AU_CM / year / physical_mass;
                    let dt = 1. / 365.25;
                    let w = rate * dt * year;
                    let delta = relative * (-w / (1. + w));
                    for m in [packet, packet / 10.] {
                        let mut p = Solid {
                            id: 1,
                            class,
                            m,
                            ice: 0.,
                            size: PL,
                            r: DVec3::new(a, 0., height * h),
                            v: initial,
                        };
                        p.drag(G, dt);
                        assert!((p.v - initial).distance(delta) < 2e-15 + 1e-12 * delta.length());
                    }
                }
            }
        }
    }
}
