//! Multiple time steps for the massive-tracer disk. All forces, including
//! the smooth close/far partition, are evaluated at full precision.
use super::*;
#[cfg(not(target_arch = "wasm32"))]
use rayon::prelude::*;

const BLOCK: usize = 256;

// Fixed blocks give the same reduction tree for every worker count.
fn forces(b: &[Solid], n: usize, a: &mut [DVec3]) {
    let (cores, packets) = b.split_at(n);
    let (main, rest) = a.split_at_mut(n);
    let mut host = DVec3::ZERO;
    main.fill(DVec3::ZERO);
    for (i, p) in cores.iter().enumerate() {
        for (j, q) in cores.iter().enumerate().skip(i + 1) {
            let f = gravity(q.r - p.r);
            main[i] += q.m * f;
            main[j] -= p.m * f;
        }
    }
    for p in b {
        let rr = p.r.length_squared();
        host += p.r * (G * EARTH * p.m / (rr * rr.sqrt()));
    }
    let chunk = |(data, out): (&[Solid], &mut [DVec3])| {
        let mut reaction = [DVec3::ZERO; 75];
        for (p, k) in data.iter().zip(out) {
            let mut sum = DVec3::ZERO;
            for (q, r) in cores.iter().zip(&mut reaction) {
                let f = gravity(q.r - p.r);
                sum += q.m * f;
                *r -= p.m * f;
            }
            *k = sum - host;
        }
        reaction
    };
    #[cfg(not(target_arch = "wasm32"))]
    let reactions: Vec<_> = packets
        .par_chunks(BLOCK)
        .zip(rest.par_chunks_mut(BLOCK))
        .map(chunk)
        .collect();
    #[cfg(target_arch = "wasm32")]
    let reactions: Vec<_> = packets
        .chunks(BLOCK)
        .zip(rest.chunks_mut(BLOCK))
        .map(chunk)
        .collect();
    for block in reactions {
        for (k, r) in main.iter_mut().zip(block) {
            *k += r;
        }
    }
    for k in main {
        *k -= host;
    }
}

#[inline]
fn gravity(d: DVec3) -> DVec3 {
    let rr = d.length_squared();
    d * (G * EARTH / (rr * rr.sqrt()))
}

// Keep the switch fixed during both kicks and all internal substeps.
// At the outer edge the short force and its first two derivatives vanish.
#[derive(Clone, Copy)]
struct Edge {
    pair: Pair,
    cutoff: f64,
    hill: f64,
}
impl Edge {
    fn near(self, d: DVec3) -> DVec3 {
        let x = (2. * (1. - d.length() / self.cutoff)).clamp(0., 1.);
        gravity(d) * (x * x * x * (10. + x * (6. * x - 15.)))
    }
}

// Relative to local circular flow, include high-eccentricity crossings in
// addition to several Hill radii. Use a guard beyond the force switch.
fn reach(p: &Solid, h: f64, mu: f64) -> f64 {
    let r = p.r.length();
    let circular = DVec3::new(-p.r.y, p.r.x, 0.) * ((mu / r).sqrt() / r);
    let speed = p.v.distance(circular);
    (3. * h * speed).max(0.012 * r).max(4. * p.size)
}

fn root(parent: &mut [usize], mut i: usize) -> usize {
    while parent[i] != i {
        parent[i] = parent[parent[i]];
        i = parent[i];
    }
    i
}

#[derive(Default)]
struct Group {
    members: Vec<usize>,
    edges: Vec<Edge>,
}

// Conservative intersection of projected encounter boxes. Saturation puts
// distant bodies in the end cells. False positives are resolved in f64.
const CELLS: usize = 192;
fn cells(x: f64, radius: f64) -> std::ops::RangeInclusive<usize> {
    let index = |x: f64| ((x * 16. + 96.) as usize).min(CELLS - 1);
    index(x - radius)..=index(x + radius)
}

// Four inclusive cell indices in one u32. Edge saturation can only
// introduce additional candidates. The exact test below is always in f64.
fn boxes(b: &[Solid], n: usize, h: f64, mu: f64) -> Vec<u32> {
    let max_mass = b[n..].iter().fold(0_f64, |m, p| m.max(p.m));
    b.iter()
        .enumerate()
        .map(|(i, p)| {
            let mut extent = reach(p, h, mu);
            if i < n {
                extent = extent
                    .max(5. * p.r.length() * (G * EARTH * (p.m + max_mass) / (3. * mu)).cbrt());
            }
            let x = cells(p.r.x, 2. * extent);
            let y = cells(p.r.y, 2. * extent);
            u32::from_le_bytes([
                *x.start() as u8,
                *x.end() as u8,
                *y.start() as u8,
                *y.end() as u8,
            ])
        })
        .collect()
}

// Each packet can meet any of 75 protoplanets. Three words cover them all.
fn screen(rects: &[u32], n: usize) -> Vec<u32> {
    let mut xs = [0u128; CELLS];
    let mut ys = xs;
    for (i, rect) in rects[..n].iter().enumerate() {
        let [x0, x1, y0, y1] = rect.to_le_bytes();
        for k in x0..=x1 {
            xs[k as usize] |= 1 << i;
        }
        for k in y0..=y1 {
            ys[k as usize] |= 1 << i;
        }
    }
    let mut out = Vec::with_capacity(3 * (rects.len() - n));
    for rect in &rects[n..] {
        let [x0, x1, y0, y1] = rect.to_le_bytes();
        let x = (x0..=x1).fold(0, |mask, k| mask | xs[k as usize]);
        let y = (y0..=y1).fold(0, |mask, k| mask | ys[k as usize]);
        let hits = x & y;
        out.extend([hits as u32, (hits >> 32) as u32, (hits >> 64) as u32]);
    }
    out
}

fn groups(b: &[Solid], n: usize, h: f64, mu: f64, masks: &[u32]) -> Option<Vec<Group>> {
    let mut parent: Vec<_> = (0..b.len()).collect();
    let mut edges = Vec::new();
    let mut bounds = [0.; 75];
    for (i, p) in b[..n].iter().enumerate() {
        bounds[i] = reach(p, h, mu);
    }
    let mut map = vec![usize::MAX; b.len()];
    for (j, q) in b.iter().enumerate() {
        let mut hits = if j < n {
            (1u128 << j) - 1
        } else {
            let k = 3 * (j - n);
            masks[k] as u128 | (masks[k + 1] as u128) << 32 | (masks[k + 2] as u128) << 64
        };
        if hits >> n != 0 {
            return None;
        }
        if hits == 0 {
            continue;
        }
        let bound = reach(q, h, mu);
        while hits != 0 {
            let i = hits.trailing_zeros() as usize;
            hits &= hits - 1;
            let p = b[i];
            let hill = p.r.length() * (G * EARTH * (p.m + q.m) / (3. * mu)).cbrt();
            let cutoff = (5. * hill).max(bounds[i] + bound);
            if p.r.distance_squared(q.r) > 4. * cutoff * cutoff {
                continue;
            }
            let a = root(&mut parent, i);
            let c = root(&mut parent, j);
            parent[c] = a;
            edges.push(Edge {
                pair: Pair(i, j),
                cutoff,
                hill,
            });
        }
    }
    let mut result = Vec::new();
    for e in edges {
        let r = root(&mut parent, e.pair.0);
        if map[r] == usize::MAX {
            map[r] = result.len();
            result.push(Group::default());
        }
        result[map[r]].edges.push(e);
    }
    for (i, p) in b.iter().enumerate() {
        let r = root(&mut parent, i);
        if map[r] == usize::MAX && p.needs_substeps(p.r.length(), mu) {
            map[r] = result.len();
            result.push(Group::default());
        }
        if map[r] != usize::MAX {
            result[map[r]].members.push(i);
        }
    }
    Some(result)
}

// After the first half kick the only acceleration during the drift is
// Keplerian. Until the first sink crossing, |a| <= mu / SINK^2 for each
// body. Thus their separation vector deviates from its tangent by at
// most mu * dt^2 / SINK^2. A tighter bound follows from the same argument
// at half the starting radius if neither body can leave that ball.
fn possible_contact(pair: Pair, b: &[Solid], dt: f64, mu: f64) -> bool {
    let Pair(i, j) = pair;
    let (r, v, surface) = pair.relative(b);
    let t = (-r.dot(v) / v.length_squared()).clamp(0., dt);
    let mut bound = mu / (SINK * SINK);
    let min_radius = 0.5 * b[i].r.length().min(b[j].r.length());
    let speed = b[i].v.length().max(b[j].v.length());
    if min_radius > SINK && dt * (speed + 0.5 * bound * dt) < min_radius {
        bound = mu / (min_radius * min_radius);
    }
    !t.is_finite() || (r + t * v).length() <= surface + bound * dt * dt + 1e-13
}

impl Group {
    fn kick(&self, b: &mut [Solid], dt: f64) {
        for &e in &self.edges {
            let Pair(i, j) = e.pair;
            let f = e.near(b[j].r - b[i].r) * dt;
            b[i].v += b[j].m * f;
            b[j].v -= b[i].m * f;
        }
    }
    fn evolve(
        &self,
        b: &mut [Solid],
        mu: f64,
        h: f64,
        refine: f64,
        drag: bool,
        accrete: bool,
    ) -> Result<bool, String> {
        let mut left = h;
        let mut iterations = 0;
        while left > 0. {
            let mut dt2 = left * left;
            let mut sweep = false;
            for &i in &self.members {
                let p = b[i];
                let r = p.r.length();
                if p.needs_substeps(r, mu) {
                    dt2 = dt2.min((0.12 * refine * r).powi(2) / p.v.length_squared().max(mu / r));
                    // The drift displacement cannot reach the surface
                    // outside this guard under the local speed cap.
                    if r < 1.2 * SINK && p.r.dot(p.v) < 0. {
                        let angular = p.r.cross(p.v).length_squared();
                        if angular
                            <= SINK * SINK * (p.v.length_squared() + 2. * mu * (1. / SINK - 1. / r))
                                + 1e-10
                        {
                            return Ok(false);
                        }
                    }
                }
            }
            for e in &self.edges {
                let Pair(i, j) = e.pair;
                let p = b[i];
                let q = b[j];
                let r2 = p.r.distance_squared(q.r);
                if r2 > e.cutoff.powi(2) * 4. {
                    continue;
                }
                if accrete && r2 < (1.04 * (p.size + q.size)).powi(2) {
                    // A captured packet can pass through the contact guard
                    // many times in one outer interval. For bound pairs with
                    // P < h, exclude clear misses locally before replay.
                    let gm = G * EARTH * (p.m + q.m);
                    let inv_a = 2. / r2.sqrt() - p.v.distance_squared(q.v) / gm;
                    if gm * inv_a.powi(3) * h * h <= std::f64::consts::TAU.powi(2) {
                        return Ok(false);
                    }
                    sweep = true;
                }
                let factor = if r2 < e.hill * e.hill { 0.02 } else { 0.12 };
                let scale = (refine * factor).powi(2) * r2;
                dt2 = dt2
                    .min(scale / p.v.distance_squared(q.v))
                    .min(scale * r2.sqrt() / (G * EARTH * (p.m + q.m)));
            }
            let dt = dt2.sqrt().min(left);
            iterations += 1;
            if dt <= 1e-15 || iterations > 100_000 {
                return Ok(false);
            }
            if drag {
                for &i in &self.members {
                    b[i].drag(mu, 0.5 * dt);
                }
            }
            self.kick(b, 0.5 * dt);
            if sweep
                && self
                    .edges
                    .iter()
                    .any(|e| possible_contact(e.pair, b, dt, mu))
            {
                return Ok(false);
            }
            for &i in &self.members {
                kepler(&mut b[i], mu, dt)?;
            }
            self.kick(b, 0.5 * dt);
            for &i in &self.members {
                if b[i].r.length_squared() <= SINK * SINK {
                    return Ok(false);
                }
                if drag {
                    b[i].drag(mu, 0.5 * dt);
                }
            }
            left -= dt;
        }
        Ok(true)
    }
}

#[wasm_bindgen]
impl Solids {
    pub fn core_count(&self) -> usize {
        self.n
    }
    pub fn encounter_boxes(&self, target: f64, days: f64) -> Result<Vec<u32>, String> {
        let (h, mu) = self.interval(target, days)?;
        Ok(boxes(&self.b, self.n, h, mu))
    }
    pub fn encounter_masks(&self, target: f64, days: f64) -> Result<Vec<u32>, String> {
        Ok(screen(&self.encounter_boxes(target, days)?, self.n))
    }
    /// Give the worker a useful CPU job during the first GPU dispatch.
    pub fn prepare_forces(&mut self) {
        if !self.forces_cached {
            forces(&self.b, self.n, &mut self.a);
            self.forces_cached = true;
        }
    }

    /// A screened step consumes the current state's packet list once.
    /// Core pairs and all gravitational forces are independent of the list.
    pub fn advance_screened(
        &mut self,
        target: f64,
        days: f64,
        masks: &[u32],
    ) -> Result<f64, String> {
        let (h, mu) = self.interval(target, days)?;
        if masks.len() != 3 * (self.b.len() - self.n) {
            return Err("Invalid encounter mask size".into());
        }
        self.step_interval(target, days, h, mu, masks)?;
        Ok(self.time)
    }

    /// One iteration is an outer step, including any contact replays.
    pub fn advance_hybrid(&mut self, target: f64, days: f64, limit: u32) -> Result<f64, String> {
        self.interval(target, days)?;
        if limit == 0 {
            return Err("Expected a positive step limit.".into());
        }
        for _ in 0..limit {
            if self.time >= target {
                break;
            }
            let (h, mu) = self.interval(target, days)?;
            let masks = screen(&boxes(&self.b, self.n, h, mu), self.n);
            self.step_interval(target, days, h, mu, &masks)?;
        }
        Ok(self.time)
    }
}

impl Solids {
    fn interval(&self, target: f64, days: f64) -> Result<(f64, f64), String> {
        if !(self.time..=3e6).contains(&target) || !(0.125..=8.).contains(&days) {
            return Err("Check the target epoch and step (0.125 to 8 days).".into());
        }
        Ok((
            (days / 365.25).min(target - self.time + self.carry),
            G * (1. + EARTH * self.gain),
        ))
    }
    fn step_interval(
        &mut self,
        target: f64,
        days: f64,
        h: f64,
        mu: f64,
        masks: &[u32],
    ) -> Result<(), String> {
        if self.time + h <= self.time {
            return Err("Disk step below time resolution.".into());
        }
        let remaining = target - self.time + self.carry;
        self.prepare_forces();
        self.forces_cached = false;
        if !self.hybrid_step(h, mu, (days / 8.).sqrt(), masks)? {
            let end = if h == remaining {
                target
            } else {
                self.time + (h - self.carry)
            };
            return self.replay(end, days);
        }
        self.forces_cached = true;
        let next = self.time + (h - self.carry);
        self.carry = (next - self.time) - (h - self.carry);
        self.time = next;
        if h == remaining {
            self.time = target;
            self.carry = 0.;
        }
        self.steps = self.steps.checked_add(1).ok_or("Step counter exhausted.")?;
        Ok(())
    }
    // The failed trial never changes the committed state. Narrow a potential
    // contact by replaying two half intervals, then let the shared adaptive
    // solver bracket the first impact and recompute the entire system there.
    fn replay(&mut self, end: f64, days: f64) -> Result<(), String> {
        if end - self.time <= 2e-5 || self.b.len() < 128 {
            self.advance(end, days, 1_000_000)?;
            if self.time < end {
                return Err("Unresolved close encounter.".into());
            }
        } else {
            self.advance_hybrid(0.5 * (self.time + end), days, 1)?;
            self.advance_hybrid(end, days, 1)?;
        }
        Ok(())
    }

    fn hybrid_step(&mut self, h: f64, mu: f64, refine: f64, masks: &[u32]) -> Result<bool, String> {
        let groups = groups(&self.b, self.n, h, mu, masks).ok_or("Invalid encounter mask bits")?;
        self.trial.clone_from(&self.b);
        let b = &mut self.trial;
        let mut local = vec![false; b.len()];
        for g in &groups {
            for &i in &g.members {
                local[i] = true;
                b[i].v += 0.5 * h * self.a[i];
            }
            g.kick(b, -0.5 * h);
            if !g.evolve(b, mu, h, refine, self.drag, self.accrete)? {
                return Ok(false);
            }
        }
        let drift = |(i, p): (usize, &mut Solid)| -> Result<(), String> {
            if !local[i] {
                if self.drag {
                    p.drag(mu, 0.5 * h);
                }
                p.v += 0.5 * h * self.a[i];
                kepler(p, mu, h)?;
            }
            Ok(())
        };
        #[cfg(not(target_arch = "wasm32"))]
        b.par_iter_mut()
            .enumerate()
            .with_min_len(128)
            .try_for_each(drift)?;
        #[cfg(target_arch = "wasm32")]
        b.iter_mut().enumerate().try_for_each(drift)?;
        forces(b, self.n, &mut self.a);
        for g in &groups {
            g.kick(b, -0.5 * h);
        }
        for (i, p) in b.iter_mut().enumerate() {
            p.v += 0.5 * h * self.a[i];
            if !local[i] && self.drag {
                p.drag(mu, 0.5 * h);
            }
            if !p.r.is_finite() || !p.v.is_finite() || p.r.length_squared() <= SINK * SINK {
                return Ok(false);
            }
        }
        std::mem::swap(&mut self.b, &mut self.trial);
        Ok(true)
    }
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::*;

    #[test]
    fn blocked_forces_match_independent_shared_kernel() {
        let d = Solids::new(&disk_state(2005), 0., 0., true, true).unwrap();
        let mut direct = d.a.clone();
        let mut blocked = d.a.clone();
        accelerations(&d.b, d.n, &mut direct, 8. / 365.25, 1., G);
        forces(&d.b, d.n, &mut blocked);
        for (a, b) in direct.iter().zip(blocked) {
            assert!(a.distance(b) < 1e-16 + 5e-14 * a.length());
        }
    }

    #[test]
    fn projected_screen_includes_every_close_pair() {
        for seed in [0, 2005, u32::MAX] {
            let mut d = Solids::new(&disk_state(seed), 0., 0., true, true).unwrap();
            // Exercise both saturated edges, a very fast packet, a thick
            // disk and a packet more massive than the largest Table 1 packet.
            d.b[0].r.x = 1e3;
            d.b[d.n].r.x = -1e3;
            d.b[d.n + 1].v.x += 100.;
            d.b[d.n + 2].r.z += 2.;
            d.b[d.n + 3].m = 0.25;
            let h = 8. / 365.25;
            let masks = d.encounter_masks(1., 8.).unwrap();
            let bounds: Vec<_> = d.b.iter().map(|p| reach(p, h, G)).collect();
            for (j, q) in d.b.iter().enumerate().skip(d.n) {
                for (i, p) in d.b[..d.n].iter().enumerate() {
                    let hill = p.r.length() * (EARTH * (p.m + q.m) / 3.).cbrt();
                    let cutoff = (5. * hill).max(bounds[i] + bounds[j]);
                    if p.r.distance(q.r) <= 2. * cutoff {
                        assert_ne!(masks[3 * (j - d.n) + i / 32] & (1 << (i % 32)), 0);
                    }
                }
            }
        }
    }

    #[test]
    fn workers_and_restart_preserve_reduction_order() {
        let integrate = |threads, restart| {
            rayon::ThreadPoolBuilder::new()
                .num_threads(threads)
                .build()
                .unwrap()
                .install(|| {
                    let mut s = Solids::new(&disk_state(2005), 0., 0., true, true).unwrap();
                    if restart {
                        s.advance_hybrid(0.25, 8., 4).unwrap();
                        let mut next =
                            Solids::new(&s.rows(), s.time(), s.gain(), true, true).unwrap();
                        next.restore_clock(s.clock_error()).unwrap();
                        s = next;
                    }
                    assert_eq!(s.advance_hybrid(0.25, 8., 20).unwrap(), 0.25);
                    (s.rows(), s.drain())
                })
        };
        assert_eq!(integrate(1, false), integrate(3, true));
    }
}
