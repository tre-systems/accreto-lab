//! Whole-system modified midpoint extrapolation. The regular output grid never
//! determines whether a close approach is detected.
use super::migration;
use super::{Body, DVec3, G, System, gravity};
use glam::DVec4;
use wasm_bindgen::prelude::*;

type State = Vec<Body>;

fn rates(b: &[Body], a: &mut [DVec3], drive: bool) -> Result<DVec4, String> {
    gravity(b, a, 0.)?;
    if drive {
        migration::apply(b, a)
    } else {
        Ok(DVec4::ZERO)
    }
}

struct Extrapolator {
    drive: bool,
    changes: [DVec4; 8],
    tol: f64,
    a: Vec<DVec3>,
    table: Vec<State>,
    previous: State,
    next: State,
}

impl Extrapolator {
    fn new(initial: &[Body], tol: f64) -> Self {
        Self {
            tol,
            drive: false,
            changes: [DVec4::ZERO; 8],
            a: vec![DVec3::ZERO; initial.len()],
            table: vec![initial.to_vec(); 8],
            previous: initial.to_vec(),
            next: initial.to_vec(),
        }
    }

    // Modified midpoint with endpoint averaging, then polynomial extrapolation
    // in 1/n² with n = 2, 4, ..., 16. Adjacent diagonals estimate local error.
    fn trial(&mut self, start: &[Body], interval: f64) -> Result<Option<State>, String> {
        for k in 0..self.table.len() {
            let n = 2 * (k + 1);
            let dt = interval / (n as f64);
            self.previous.copy_from_slice(start);
            self.next.copy_from_slice(start);
            // Integrate the work and angular impulse with the same stages
            // as the orbit, restarting their local increments from zero.
            let mut old_change = DVec4::ZERO;
            let mut change = dt * rates(start, &mut self.a, self.drive)?;
            for ((p, b), a) in self.next.iter_mut().zip(start).zip(&self.a) {
                p.r += dt * b.v;
                p.v += dt * a;
            }
            for _ in 1..n {
                old_change += 2. * dt * rates(&self.next, &mut self.a, self.drive)?;
                std::mem::swap(&mut old_change, &mut change);
                for ((p, b), a) in self.previous.iter_mut().zip(&self.next).zip(&self.a) {
                    p.r += 2. * dt * b.v;
                    p.v += 2. * dt * a;
                }
                std::mem::swap(&mut self.previous, &mut self.next);
            }
            self.changes[k] =
                0.5 * (change + old_change + dt * rates(&self.next, &mut self.a, self.drive)?);
            for (((out, p), q), a) in self.table[k]
                .iter_mut()
                .zip(&self.next)
                .zip(&self.previous)
                .zip(&self.a)
            {
                out.r = (p.r + q.r + dt * p.v) * 0.5;
                out.v = (p.v + q.v + dt * a) * 0.5;
            }
            if k == 0 {
                continue;
            }
            // Keep the preceding diagonal until the new one is complete.
            self.previous.copy_from_slice(&self.table[0]);
            for j in (0..k).rev() {
                let scale = 1. / (((k + 1) as f64 / (j + 1) as f64).powi(2) - 1.);
                self.changes[j] =
                    self.changes[j + 1] + (self.changes[j + 1] - self.changes[j]) * scale;
                let (left, right) = self.table.split_at_mut(j + 1);
                for (old, new) in left[j].iter_mut().zip(&right[0]) {
                    old.r = new.r + (new.r - old.r) * scale;
                    old.v = new.v + (new.v - old.v) * scale;
                }
            }
            if k >= 3
                && self.table[0].iter().zip(&self.previous).all(|(p, q)| {
                    p.r.distance(q.r) <= self.tol * (1e-3 + p.r.length())
                        && p.v.distance(q.v) <= self.tol * (1e-3 + p.v.length())
                })
            {
                return Ok(Some(self.table[0].clone()));
            }
        }
        Ok(None)
    }
}

#[derive(Clone, Copy)]
struct Pair(usize, usize);
impl Pair {
    fn separation(self, b: &[Body]) -> f64 {
        b[self.0].r.distance(b[self.1].r)
    }
    fn slope(self, b: &[Body]) -> f64 {
        let (p, q) = (b[self.0], b[self.1]);
        (q.r - p.r).dot(q.v - p.v)
    }
}

enum Root {
    Minimum,
    Surface(f64),
    MigrationEnd,
}

struct Event {
    budget: DVec4,
    pair: Pair,
    time: f64,
    step: u32,
    state: State,
}
impl Event {
    fn distance(&self) -> f64 {
        self.pair.separation(&self.state)
    }
    fn report(&self) -> Vec<f64> {
        let Pair(i, j) = self.pair;
        let mut data = vec![
            self.time,
            i as f64,
            j as f64,
            self.distance(),
            self.state[i].v.distance(self.state[j].v),
            self.step as f64,
        ];
        data.extend(self.budget.to_array());
        data.extend(
            System {
                bodies: self.state.clone(),
                acceleration: vec![],
            }
            .snapshot(),
        );
        data
    }
}

#[wasm_bindgen]
pub struct Adaptive {
    system: System,
    solver: Extrapolator,
    budget: DVec4,
    cutoff: bool,
    radii: Vec<f64>,
    floor: f64,
    closest: Event,
    contact: Option<Event>,
    time: f64,
    clock_error: f64,
    steps: u32,
    rejected: u32,
    min_step: f64,
}

#[wasm_bindgen]
impl Adaptive {
    #[wasm_bindgen(constructor)]
    pub fn new(rows: &[f64], tol: f64, radii: &[f64], floor: f64) -> Result<Adaptive, String> {
        let system = System::new(rows)?;
        let b = &system.bodies;
        if !(1e-14..=1e-6).contains(&tol)
            || !floor.is_finite()
            || floor < 0.
            || radii.len() != b.len()
            || radii.iter().any(|x| !x.is_finite() || *x < 0.)
        {
            return Err("Invalid adaptive tolerance, radii or stop distance.".into());
        }
        let mut pair = Pair(0, 1);
        for j in 1..b.len() {
            for i in 0..j {
                let p = Pair(i, j);
                if p.separation(b) <= floor.max(radii[i] + radii[j]) {
                    return Err(format!(
                        "Bodies {i} and {j} start at or inside the stop distance. Check radii and positions."
                    ));
                }
                if p.separation(b) < pair.separation(b) {
                    pair = p;
                }
            }
        }
        let closest = Event {
            budget: DVec4::ZERO,
            pair,
            time: 0.,
            step: 0,
            state: b.clone(),
        };
        let solver = Extrapolator::new(b, tol);
        Ok(Self {
            system,
            solver,
            budget: DVec4::ZERO,
            cutoff: false,
            radii: radii.to_vec(),
            floor,
            closest,
            contact: None,
            time: 0.,
            clock_error: 0.,
            steps: 0,
            rejected: 0,
            min_step: f64::INFINITY,
        })
    }

    pub fn enable_type_ii(&mut self) -> Result<(), String> {
        let a = migration::axis(&self.system.bodies);
        if self.time != 0. || !(a > migration::END_A + 1e-12 && a.is_finite()) {
            return Err("Start with a bound giant outside 0.1 AU.".into());
        }
        self.solver.drive = true;
        Ok(())
    }
    pub fn budget(&self) -> Vec<f64> {
        self.budget.to_array().to_vec()
    }
    pub fn at_cutoff(&self) -> bool {
        self.cutoff
    }
    pub fn snapshot(&self) -> Vec<f64> {
        self.system.snapshot()
    }
    pub fn closest(&self) -> Vec<f64> {
        self.closest.report()
    }
    pub fn stop(&self) -> Vec<f64> {
        self.contact.as_ref().map_or_else(Vec::new, Event::report)
    }
    pub fn steps(&self) -> u32 {
        self.steps
    }
    pub fn rejected(&self) -> u32 {
        self.rejected
    }
    pub fn min_step(&self) -> f64 {
        self.min_step
    }
    pub fn stopped(&self) -> bool {
        self.contact.is_some()
    }

    /// Integrate to an absolute elapsed time or the first inward crossing.
    pub fn until(&mut self, target: f64, cap: f64, single: bool) -> Result<f64, String> {
        if !target.is_finite() || target < self.time || !cap.is_finite() || cap <= 0. {
            return Err("Invalid adaptive interval.".into());
        }
        while self.time < target && self.contact.is_none() {
            if self.steps >= 5_000_000 {
                return Err("Adaptive step budget exceeded. Shorten the run.".into());
            }
            // Kahan summation keeps the interval actually integrated in sync
            // with the reported clock. Consume the carry at each exact output.
            let remaining = (target - self.time) + self.clock_error;
            let mut dt = remaining.min(cap).min(self.pair_limit());
            // Do not take a spurious last step just to absorb clock rounding.
            if remaining - dt <= 8. * f64::EPSILON * target {
                dt = remaining;
            }
            let next = loop {
                if self.after(dt) <= self.time || dt < 1e-16 && dt < remaining {
                    return Err("Encounter falls below time resolution. Supply physical radii or a larger stop distance.".into());
                }
                if let Some(result) = self.solver.trial(&self.system.bodies, dt)? {
                    break result;
                }
                self.rejected += 1;
                dt *= 0.5;
            };
            let next_budget = self.budget + self.solver.changes[0];
            self.inspect(&next, dt, next_budget)?;
            self.steps += 1;
            if let Some(event) = &self.contact {
                self.min_step = self.min_step.min(event.time - self.time);
                self.time = event.time;
                self.budget = event.budget;
                self.system.bodies.clone_from(&event.state);
            } else {
                self.min_step = self.min_step.min(dt);
                if dt == remaining {
                    self.time = target;
                    self.clock_error = 0.;
                } else {
                    let adjusted = dt - self.clock_error;
                    let next_time = self.after(dt);
                    self.clock_error = (next_time - self.time) - adjusted;
                    self.time = next_time;
                }
                self.budget = next_budget;
                self.system.bodies = next;
            }
            if single {
                break;
            }
        }
        Ok(self.time)
    }
}

impl Adaptive {
    fn after(&self, dt: f64) -> f64 {
        self.time + (dt - self.clock_error)
    }

    fn pair_limit(&self) -> f64 {
        let b = &self.system.bodies;
        let mut limit = f64::INFINITY;
        for (j, q) in b.iter().enumerate() {
            for p in &b[..j] {
                let d2 = p.r.distance_squared(q.r);
                limit = limit
                    .min(d2 / p.v.distance_squared(q.v))
                    .min(d2 * d2.sqrt() / (G * (p.m + q.m)));
            }
        }
        0.15 * limit.sqrt()
    }

    // Reintegrate from the left bracket. For a minimum solve r·v = 0, for
    // an inward crossing solve |r| = threshold on the descending branch.
    fn root(&mut self, pair: Pair, mut hi: f64, root: Root) -> Result<Event, String> {
        let mut lo = 0.;
        for _ in 0..48 {
            let mid = (lo + hi) * 0.5;
            let (state, _) = self.refined(mid)?;
            let after = match root {
                Root::MigrationEnd => migration::axis(&state) <= migration::END_A,
                Root::Surface(r) => pair.separation(&state) <= r,
                Root::Minimum => pair.slope(&state) >= 0.,
            };
            if after {
                hi = mid;
            } else {
                lo = mid;
            }
            if hi - lo <= 1e-14 || self.after(hi) == self.after(lo) {
                break;
            }
        }
        let (state, budget) = self.refined(hi)?;
        Ok(Event {
            time: self.after(hi),
            step: self.steps + 1,
            pair,
            state,
            budget,
        })
    }
    fn refined(&mut self, dt: f64) -> Result<(State, DVec4), String> {
        for parts in [1, 2, 4, 8, 16] {
            let mut state = self.system.bodies.clone();
            let mut complete = true;
            let mut budget = self.budget;
            for _ in 0..parts {
                let Some(next) = self.solver.trial(&state, dt / f64::from(parts))? else {
                    complete = false;
                    break;
                };
                budget += self.solver.changes[0];
                state = next;
            }
            if complete {
                return Ok((state, budget));
            }
        }
        Err("Encounter refinement failed. Reduce the maximum step.".into())
    }
    fn inspect(&mut self, end: &[Body], dt: f64, budget: DVec4) -> Result<(), String> {
        if self.solver.drive && migration::axis(end) <= migration::END_A {
            self.contact = Some(self.root(Pair(0, 1), dt, Root::MigrationEnd)?);
            self.cutoff = true;
        }
        let mut minima = Vec::new();
        let mut nearest = Pair(0, 1);
        for j in 1..end.len() {
            for i in 0..j {
                let pair = Pair(i, j);
                let start = &self.system.bodies;
                let floor = self.floor.max(self.radii[i] + self.radii[j]);
                let mut bracket = dt;
                let mut crossed = pair.separation(end) <= floor;
                if !crossed && pair.slope(start) < 0. && pair.slope(end) >= 0. {
                    let event = self.root(pair, dt, Root::Minimum)?;
                    crossed = event.distance() <= floor;
                    if crossed {
                        bracket = (event.time - self.time) + self.clock_error;
                    }
                    minima.push(event);
                }
                if crossed {
                    let event = self.root(pair, bracket, Root::Surface(floor))?;
                    if self
                        .contact
                        .as_ref()
                        .is_none_or(|old| event.time < old.time)
                    {
                        self.cutoff = false;
                        self.contact = Some(event);
                    }
                }
                if pair.separation(end) < nearest.separation(end) {
                    nearest = pair;
                }
            }
        }
        let (time, state, budget) = if let Some(contact) = &self.contact {
            // Recheck all endpoint distances at the first crossing, not beyond it.
            for j in 1..end.len() {
                for i in 0..j {
                    if Pair(i, j).separation(&contact.state) < nearest.separation(&contact.state) {
                        nearest = Pair(i, j);
                    }
                }
            }
            (contact.time, &contact.state[..], contact.budget)
        } else {
            (self.after(dt), end, budget)
        };
        for event in minima {
            if event.time <= time && event.distance() < self.closest.distance() {
                self.closest = event;
            }
        }
        if nearest.separation(state) < self.closest.distance() {
            self.closest = Event {
                budget,
                pair: nearest,
                time,
                step: self.steps + 1,
                state: state.to_vec(),
            };
        }
        Ok(())
    }
}
