//! Fogg & Nelson (2005), equations 5–6. The giant is particle 1.
//! External acceleration acts on the giant alone. No reaction on the host.
use super::{Body, G};
use glam::{DVec3, DVec4};

pub const END_A: f64 = 0.1;
pub const TAU_5: f64 = 237_000.;

pub fn axis(b: &[Body]) -> f64 {
    let r = b[1].r - b[0].r;
    let v = b[1].v - b[0].v;
    (2. / r.length() - v.length_squared() / (G * (b[0].m + b[1].m))).recip()
}

// Return instantaneous external power and torque in the integration frame.
pub fn apply(b: &[Body], a: &mut [DVec3]) -> Result<DVec4, String> {
    let giant = b[1];
    let r = giant.r - b[0].r;
    let v = giant.v - b[0].v;
    let x = axis(b) / 5.;
    if !(x > 0. && x.is_finite()) {
        return Err("Type II prescription requires a bound giant.".into());
    }
    let tau = TAU_5 * x * x.sqrt();
    let radial = r * (v.dot(r) / r.length_squared());
    let extra = -(0.5 * v + 50. * (radial + v.z * DVec3::Z)) / tau;
    a[1] += extra;
    let force = giant.m * extra;
    Ok(giant.r.cross(force).extend(giant.v.dot(force)))
}
