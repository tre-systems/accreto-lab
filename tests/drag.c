// Independent implementation of Fogg & Nelson (2005), Eqs. 3, 4, 8, 9.
// One planetesimal, no fitted coefficients. Calculate drag in cgs units.
#include <math.h>
#include "rebound.h"

static void drag(struct reb_simulation *s, double density) {
    const struct reb_particle star = s->particles[0];
    struct reb_particle *p = &s->particles[1];
    const double au = 1.495978707e13, year = 365.25 * 86400.;
    double x = p->x - star.x, y = p->y - star.y, z = p->z - star.z;
    double a = hypot(x, y), h = 0.045 * pow(a, 1.25);
    double rho = 3 * 2e-9 * (160./240.) * (7./10.) * pow(a, -2.75) * exp(-z*z/(h*h));
    double eta = 0.0019 * sqrt(a);
    double gas = sqrt((1. - 2.*eta) * s->G * star.m / a);
    double u = (p->vx - star.vx + y * gas/a) * au/year;
    double v = (p->vy - star.vy - x * gas/a) * au/year;
    double w = (p->vz - star.vz) * au/year;
    double radius = 10.*1e5, area = M_PI * radius * radius;
    double mass = 4./3. * area * radius * density;
    double coeff = 0.5 * rho * area / mass * sqrt(u*u+v*v+w*w) * year*year/au;
    p->ax -= coeff * u;
    p->ay -= coeff * v;
    p->az -= coeff * w;
}
void rocky(struct reb_simulation *s) { drag(s,3.); }
void icy(struct reb_simulation *s) { drag(s,2.); }
