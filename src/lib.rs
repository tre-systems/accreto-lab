//! Direct Newtonian dynamics in AU, solar masses and years with G = 4π².
//! Barycentric state, astrocentric osculating elements. The first body is the host.
use glam::DVec3;
use std::f64::consts::TAU;
use wasm_bindgen::prelude::*;

mod adaptive;
mod disk;
mod growth;
mod migration;
pub mod solids;

const G: f64 = TAU * TAU;

#[derive(Clone, Copy, Debug)]
struct Body {
    m: f64,
    r: DVec3,
    v: DVec3,
}

#[wasm_bindgen]
pub struct System {
    bodies: Vec<Body>,
    acceleration: Vec<DVec3>,
}

#[wasm_bindgen]
impl System {
    /// Each row is [m, x, y, z, vx, vy, vz]. Do not recenter an exact restart.
    #[wasm_bindgen(constructor)]
    pub fn new(rows: &[f64]) -> Result<System, String> {
        if !rows.len().is_multiple_of(7) || !(2..=65).contains(&(rows.len() / 7)) {
            return Err("Expected a star and 1–64 planets.".into());
        }
        let mut bodies = Vec::new();
        for row in rows.as_chunks::<7>().0 {
            if row[0] <= 0. || !row.iter().all(|x| x.is_finite()) {
                return Err("Each mass must be positive and each coordinate finite.".into());
            }
            bodies.push(Body {
                m: row[0],
                r: DVec3::from_slice(&row[1..4]),
                v: DVec3::from_slice(&row[4..]),
            });
        }
        let mut system = Self {
            acceleration: vec![DVec3::ZERO; bodies.len()],
            bodies,
        };
        system.forces(0.)?;
        Ok(system)
    }

    /// Fourth-order symmetric composition of kick-drift-kick maps (Yoshida).
    pub fn advance(&mut self, steps: u32, h: f64) -> Result<(), String> {
        if !(h.is_finite() && h != 0.) {
            return Err("Invalid timestep.".into());
        }
        const W: f64 = 1.351_207_191_959_657_8; // 1 / (2 - 2^(1/3))
        self.guard(h)?;
        for _ in 0..steps {
            for dt in [W * h, (1. - 2. * W) * h, W * h] {
                for (p, a) in self.bodies.iter_mut().zip(&self.acceleration) {
                    p.v += *a * (dt * 0.5);
                    p.r += p.v * dt;
                }
                self.forces(h)?;
                for (p, a) in self.bodies.iter_mut().zip(&self.acceleration) {
                    p.v += *a * (dt * 0.5);
                }
            }
        }
        Ok(())
    }

    /// Energy, angular momentum vector, then [m, x, y, z, vx, vy, vz, a, e, i°] per body.
    pub fn snapshot(&self) -> Vec<f64> {
        let mut energy = 0.;
        let mut angular = DVec3::ZERO;
        let star = self.bodies[0];
        let mut result = vec![0.; 4];
        for (k, p) in self.bodies.iter().enumerate() {
            energy += 0.5 * p.m * p.v.length_squared();
            angular += p.m * p.r.cross(p.v);
            for q in &self.bodies[..k] {
                energy -= G * p.m * q.m / p.r.distance(q.r);
            }
            result.push(p.m);
            result.extend(p.r.to_array());
            result.extend(p.v.to_array());
            if k == 0 {
                result.extend([0.; 3]);
                continue;
            }
            let r = p.r - star.r;
            let v = p.v - star.v;
            let l = r.cross(v);
            let mu = G * (star.m + p.m);
            let a = 1. / (2. / r.length() - v.length_squared() / mu);
            let e = (v.cross(l) / mu - r.normalize()).length();
            let i = l.x.hypot(l.y).atan2(l.z).to_degrees();
            result.extend([a, e, i]);
        }
        result[0] = energy;
        result[1..4].copy_from_slice(&angular.to_array());
        result
    }
}

impl System {
    fn guard(&self, h: f64) -> Result<(), String> {
        for (j, q) in self.bodies.iter().enumerate() {
            for (i, p) in self.bodies[..j].iter().enumerate() {
                check_pair(p, q, i, j, h, p.r.distance_squared(q.r))?;
            }
        }
        Ok(())
    }

    fn forces(&mut self, h: f64) -> Result<(), String> {
        gravity(&self.bodies, &mut self.acceleration, h)
    }
}

fn gravity(bodies: &[Body], acceleration: &mut [DVec3], h: f64) -> Result<(), String> {
    acceleration.fill(DVec3::ZERO);
    for (j, q) in bodies.iter().enumerate() {
        for (i, p) in bodies[..j].iter().enumerate() {
            let d = q.r - p.r;
            let d2 = d.length_squared();
            check_pair(p, q, i, j, h, d2)?;
            let f = d * (G / (d2 * d2.sqrt()));
            acceleration[i] += f * q.m;
            acceleration[j] -= f * p.m;
        }
    }
    Ok(())
}

// Refuse a poorly resolved crossing or free fall. This is not contact detection.
fn check_pair(p: &Body, q: &Body, i: usize, j: usize, h: f64, d2: f64) -> Result<(), String> {
    let limit = (4. * h).powi(2);
    if !d2.is_finite()
        || d2 <= limit * p.v.distance_squared(q.v)
        || d2 * d2.sqrt() <= limit * G * (p.m + q.m)
    {
        return Err(format!(
            "Unresolved approach between bodies {i} and {j} (0 = host). Increase steps per orbit or shorten the run."
        ));
    }
    Ok(())
}

/// Relative planetary perturbation of a test mass in the host's XY plane.
/// Rows are host-relative [x, y, z, m / M_star]. Points at a singularity are masked.
#[wasm_bindgen]
pub fn perturbations(rows: &[f64], points: &[f64]) -> Vec<f64> {
    let planets: Vec<_> = rows
        .as_chunks::<4>()
        .0
        .iter()
        .map(|p| {
            let r = DVec3::from_slice(p);
            (r, p[3], r * (p[3] / r.length().powi(3)))
        })
        .collect();
    points
        .as_chunks::<2>()
        .0
        .iter()
        .map(|xy| {
            let x = DVec3::new(xy[0], xy[1], 0.);
            let mut delta = DVec3::ZERO;
            for &(r, mass, indirect) in &planets {
                let d = r - x;
                delta += d * (mass / d.length().powi(3)) - indirect;
            }
            delta.length() * x.length_squared()
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn circular() -> System {
        let m = 0.001_f64;
        let v = TAU * (1. + m).sqrt();
        let x = 1. / (1. + m);
        System::new(&[
            1.,
            -m * x,
            0.,
            0.,
            0.,
            -v * m * x,
            0.,
            m,
            x,
            0.,
            0.,
            0.,
            v * x,
            0.,
        ])
        .unwrap()
    }

    #[test]
    fn kepler_phase_converges_at_fourth_order() {
        let phase_error = |n| {
            let mut s = circular();
            let initial = s.bodies[1].r;
            s.advance(n, 1. / (1.001_f64.sqrt() * n as f64)).unwrap();
            s.bodies[1].r.distance(initial)
        };
        let coarse = phase_error(100);
        let fine = phase_error(200);
        assert!((15.8..16.2).contains(&(coarse / fine)));
        assert!(fine < 1e-5);
    }

    #[test]
    fn conserved_quantities_and_reversibility() {
        let mut s = circular();
        s.bodies[1].v.y *= 0.93;
        s.bodies[1].v.z = 0.1;
        let initial = s.snapshot();
        s.advance(2000, 0.005).unwrap();
        let result = s.snapshot();
        assert!((result[0] / initial[0] - 1.).abs() < 1e-6);
        assert!((result[3] / initial[3] - 1.).abs() < 1e-12);
        s.advance(2000, -0.005).unwrap();
        assert!(
            initial
                .iter()
                .zip(s.snapshot())
                .all(|(a, b)| (a - b).abs() < 1e-9)
        );
    }

    #[test]
    fn rejects_close_pairs_and_unresolved_steps() {
        assert!(System::new(&[1.; 14]).is_err());
        assert!(circular().advance(1, 0.1).is_err());
    }

    #[test]
    fn differential_force_includes_host_acceleration() {
        let f = perturbations(&[2., 0., 0., 0.001], &[1., 0., -1., 0., 0., 0.]);
        assert!((f[0] - 0.00075).abs() < 1e-15);
        assert!((f[1] - 0.001 * (0.25 - 1. / 9.)).abs() < 1e-15);
        assert_eq!(f[2], 0.);
    }
}
