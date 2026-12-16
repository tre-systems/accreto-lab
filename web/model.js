// Lab state rows are barycentric [solar masses, AU × 3, AU/yr × 3].
export const EARTH = 3.0034896e-6;
export const TAU = 2 * Math.PI;
export const schema = 'accreto-lab/v1';
const deg = Math.PI / 180;

// Name, Earth masses, a (AU), e, i, ascending node, argument of periapsis, true anomaly (degrees)
export const presets = {
  warm: {
    name: 'Warm Jupiter',
    star: 1,
    planets: [
      ['Giant', 159, 0.46, 0.06, 0, 0, 15, 38],
      ['Inner', 1, 0.89, 0.095, 2, 60, 50, 125],
      ['Outer', 1.7, 1.42, 0.16, 4, 15, 30, 65],
    ],
  },
  resonance: {
    name: 'Near 3:2',
    star: 1,
    planets: [
      ['Planet b', 8, 0.8, 0.025, 0, 0, 50, 0],
      ['Planet c', 12, 1.053, 0.035, 1, 0, 95, 180],
    ],
  },
  kepler: { name: 'Kepler control', star: 1, planets: [['Planet b', 1, 1, 0.1, 0, 0, 0, 0]] },
};

function requireInput(condition, message = 'Invalid or missing state data.') {
  if (!condition) throw new Error(message);
}

function barycentric(rows) {
  const mass = rows.reduce((sum, p) => sum + p[0], 0);
  for (let i = 1; i < 7; i++) {
    const offset = rows.reduce((sum, p) => sum + p[0] * p[i], 0) / mass;
    for (const p of rows) p[i] -= offset;
  }
  return rows;
}

export function synthetic(input) {
  const { name, star, planets } = input;
  requireInput(
    Number.isFinite(star) && star > 0 && planets.length,
    'Enter a positive host mass and at least one planet.',
  );
  const rows = [[star, 0, 0, 0, 0, 0, 0]];
  const names = ['Host'];
  for (const [label, mass, a, e, inc, node, arg, f] of planets) {
    requireInput(
      [mass, a, e, inc, node, arg, f].every(Number.isFinite) &&
        mass > 0 &&
        a > 0 &&
        e >= 0 &&
        e < 1 &&
        inc >= 0 &&
        inc <= 180,
      'Check mass, axis, eccentricity (0 ≤ e < 1) and inclination (0–180°).',
    );
    const p = a * (1 - e * e);
    const radius = p / (1 + e * Math.cos(f * deg));
    const speed = TAU * Math.sqrt((star + mass * EARTH) / p);
    const rotate = (x, y) => {
      const u = x * Math.cos(arg * deg) - y * Math.sin(arg * deg);
      const v = x * Math.sin(arg * deg) + y * Math.cos(arg * deg);
      const w = v * Math.cos(inc * deg);
      return [
        u * Math.cos(node * deg) - w * Math.sin(node * deg),
        u * Math.sin(node * deg) + w * Math.cos(node * deg),
        v * Math.sin(inc * deg),
      ];
    };
    const c = Math.cos(f * deg),
      s = Math.sin(f * deg);
    rows.push([mass * EARTH, ...rotate(radius * c, radius * s), ...rotate(-speed * s, speed * (e + c))]);
    names.push(label);
  }
  return validate({
    name,
    names,
    rows: barycentric(rows),
    epoch: 0,
    source: { kind: 'synthetic', elements: input },
  });
}

export function fromAccreto(cutoff) {
  const { star_solar, earth_solar, particles, age_myr, orbital_years, profile, seed } = cutoff;
  requireInput(
    [star_solar, earth_solar, age_myr, orbital_years].every((x) => Number.isFinite(x) && x > 0) &&
      Array.isArray(particles) &&
      particles.length &&
      particles.every((p) => Number.isFinite(p.mass_me) && p.mass_me > 0) &&
      typeof profile === 'string' &&
      /^\d+$/.test(seed) &&
      cutoff.post_gas_years === 0,
    'Expected an Accreto gas-cutoff state with both source clocks.',
  );
  const retained = particles.filter((p) => p.mass_me >= 0.12);
  const omittedME = particles.reduce((s, p) => s + (p.mass_me < 0.12 ? p.mass_me : 0), 0);
  const rotate = (v) => {
    requireInput(Array.isArray(v) && v.length === 3 && v.every(Number.isFinite));
    return [v[0], -v[2], v[1]]; // Accreto prograde normal +Y → Lab +Z
  };
  const rows = [
    [star_solar, 0, 0, 0, 0, 0, 0],
    ...retained.map((p) => [p.mass_me * earth_solar, ...rotate(p.pos_au), ...rotate(p.vel_au_yr)]),
  ];
  return validate({
    name: 'Accreto ' + seed,
    epoch: 0,
    rows: barycentric(rows),
    names: ['Host', ...retained.map((p) => '#' + p.id)],
    source: {
      kind: 'accreto',
      seed,
      profile,
      age_myr,
      orbital_years,
      earth_solar,
      minimumME: 0.12,
      omitted: particles.length - retained.length,
      omittedME,
      limitation:
        'Accelerated formation. Disk age is not elapsed orbital time. Mass cut changes gravity. Gas forces, growth and collisions excluded.',
    },
  });
}

export function validate(state) {
  const { rows, names, epoch, source, name } = state;
  requireInput(
    Array.isArray(rows) && rows.length >= 2 && rows.length <= 65,
    'Choose a star with 1–64 planets.',
  );
  requireInput(
    rows.every(
      (row) => Array.isArray(row) && row.length === 7 && row.every(Number.isFinite) && row[0] > 0,
    ),
  );
  requireInput(
    Array.isArray(names) &&
      names.length === rows.length &&
      new Set(names).size === names.length &&
      [name, ...names].every(
        (s) => typeof s === 'string' && s.trim() && s.length <= 64 && !/^[=+@-]/.test(s.trim()),
      ),
    'Use unique, plain text body names.',
  );
  requireInput(Number.isFinite(epoch) && epoch >= 0 && ['synthetic', 'accreto'].includes(source?.kind));
  if (source.kind === 'accreto') {
    requireInput(
      [source.age_myr, source.orbital_years, source.omitted, source.omittedME].every(
        (n) => Number.isFinite(n) && n >= 0,
      ) &&
        source.minimumME === 0.12 &&
        typeof source.profile === 'string' &&
        /^\d+$/.test(source.seed),
    );
  }
  return state;
}

export function importState(data) {
  if (data.schema === schema) return validate(data.state);
  return fromAccreto(data.cutoff ?? data);
}

export function plan(state, years, resolution) {
  requireInput(
    Number.isFinite(years) &&
      years > 0 &&
      state.epoch + years > state.epoch &&
      Number.isInteger(resolution) &&
      resolution >= 32 &&
      resolution <= 100000,
    'Enter a positive duration and 32–100,000 steps per orbit.',
  );
  let period = Infinity;
  const host = state.rows[0];
  for (const row of state.rows.slice(1)) {
    const [m, x, y, z, u, v, w] = row.map((x, i) => (i ? x - host[i] : x + host[i]));
    const a = 1 / (2 / Math.hypot(x, y, z) - (u * u + v * v + w * w) / (TAU * TAU * m));
    requireInput(a > 0 && Number.isFinite(a), 'All initial orbits must be bound.');
    period = Math.min(period, Math.sqrt(a ** 3 / m));
  }
  requireInput(period > 0 && Number.isFinite(period), 'Invalid initial period.');
  const steps = Math.max(1, Math.ceil((years / period) * resolution));
  requireInput(
    Number.isSafeInteger(steps) && (steps * state.rows.length * (state.rows.length - 1)) / 2 <= 2e8,
    'Run exceeds the browser work limit. Reduce duration, steps or body count.',
  );
  return { years, period, resolution, steps, h: years / steps, stride: Math.ceil(steps / 1800) };
}

export function integrate(System, state, settings, factor = 1, progress = () => {}) {
  const system = new System(state.rows.flat());
  const frames = [];
  const { steps, h, stride } = settings;
  try {
    let initial;
    for (let count = 0; ; ) {
      const snap = system.snapshot();
      requireInput(
        snap.every(Number.isFinite),
        'Non-finite result. Check initial conditions and resolution.',
      );
      initial ??= snap;
      const energy = snap[0],
        angular = Array.from(snap.slice(1, 4));
      const dE = (energy - initial[0]) / Math.abs(initial[0]);
      const dL =
        Math.hypot(...angular.map((x, i) => x - initial[i + 1])) / Math.hypot(...initial.slice(1, 4));
      requireInput(
        Number.isFinite(dE) && Number.isFinite(dL),
        'Undefined relative conservation diagnostic.',
      );
      const bodies = state.rows.map((_, i) => {
        const data = snap.subarray(4 + 10 * i, 14 + 10 * i);
        return { row: Array.from(data.subarray(0, 7)), a: data[7], e: data[8], i: data[9] };
      });
      frames.push({
        time: count === steps ? settings.years : count * h,
        step: count * factor,
        energy,
        angular,
        dE,
        dL,
        bodies,
      });
      if (count === steps) break;
      const advance = Math.min(steps - count, stride);
      system.advance(advance * factor, h / factor);
      count += advance;
      if (frames.length % 40 === 0) progress(count / steps);
    }
    return frames;
  } finally {
    system.free();
  }
}

export function maxOffset(base, fine) {
  let max = 0;
  for (let k = 0; k < base.length; k++) {
    const a = base[k].bodies,
      b = fine[k].bodies;
    for (let i = 1; i < a.length; i++) {
      const d = (j) => a[i].row[j] - a[0].row[j] - (b[i].row[j] - b[0].row[j]);
      max = Math.max(max, Math.hypot(d(1), d(2), d(3)));
    }
  }
  return max;
}
