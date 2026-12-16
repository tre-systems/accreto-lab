// Lab state rows are inertial (initially barycentric) [solar masses, AU × 3, AU/yr × 3].
export const EARTH = 3.0034896e-6;
export const TAU = 2 * Math.PI;
export const schema = 'accreto-lab/v1';
const deg = Math.PI / 180;

// Name, Earth masses, a (AU), e, i, ascending node, argument of periapsis, true anomaly (degrees), optional radius (AU)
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
  migration: {
    name: 'Fogg–Nelson · Type II',
    star: 1,
    planets: [['Giant', 159, 5, 0, 0, 0, 0, 0, 0]],
    hostRadius: 0.014,
    reference: 'Fogg & Nelson (2005), Eq. 6, isolated giant control',
  },
  embryo: {
    name: 'Giant and embryo',
    star: 1,
    hostRadius: 0.014,
    planets: [
      ['Giant', 159, 5, 0.04, 2, 60, 10, 40, 0.0004],
      ['Embryo', 0.1, 3.4, 0.02, 1, 0, 100, 20, 0.00002],
    ],
    reference: 'Fogg & Nelson (2005), Eq. 6, synthetic giant and icy embryo control',
  },
  flyby: {
    name: 'Close flyby',
    star: 1,
    hostRadius: 0.00465,
    planets: [
      ['A', 1, 1, 0, 0, 0, 0, 0, 0.0000426],
      ['B', 1, 1.0695, 0.08, 0, 0, 0, -2, 0.0000426],
    ],
  },
  contact: {
    name: 'First contact',
    star: 1,
    hostRadius: 0.00465,
    planets: [
      ['A', 1, 1, 0, 0, 0, 0, 0, 0.0000426],
      ['B', 1, 1.0705, 0.08, 0, 0, 0, -2, 0.0000426],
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
    radii: [input.hostRadius ?? 0, ...planets.map((p) => p[8] ?? 0)],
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
    radii: [cutoff.star_radius_au ?? 0, ...retained.map((p) => p.radius_au ?? 0)],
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
        'Accelerated formation. Disk age is not elapsed orbital time. Mass cut changes gravity. Residual gas, growth and collision response excluded.',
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
    state.radii === undefined ||
      (Array.isArray(state.radii) &&
        state.radii.length === rows.length &&
        state.radii.every((r) => Number.isFinite(r) && r >= 0)),
    'Radii must be non-negative AU values, one per body.',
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

export function plan(
  state,
  years,
  resolution,
  { solver = 'fixed', drive = false, stopAU = 0, tolerance = 1e-11 } = {},
) {
  requireInput(['fixed', 'adaptive'].includes(solver), 'Unsupported integration method.');
  const adaptive = solver === 'adaptive';
  requireInput(
    typeof drive === 'boolean' && (!drive || adaptive),
    'Migration requires the adaptive solver.',
  );
  requireInput(
    Number.isFinite(stopAU) &&
      stopAU >= 0 &&
      Number.isFinite(tolerance) &&
      tolerance >= 1e-13 &&
      tolerance <= 1e-7,
    'Use a non-negative stop distance and a tolerance from 10⁻¹³ to 10⁻⁷.',
  );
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
    Number.isSafeInteger(steps) &&
      (steps * state.rows.length * (state.rows.length - 1)) / 2 <= (adaptive ? 1e7 : 2e8),
    'Run exceeds the browser work limit. Reduce duration, steps or body count.',
  );
  return {
    solver,
    drive,
    force: drive
      ? 'Fogg & Nelson 2005 Eq. 6, body 1, tau(5 AU)=237000 yr, end at a=0.1 AU'
      : 'Newtonian gravity',
    stopAU: adaptive ? stopAU : 0,
    tolerance: adaptive ? tolerance : undefined,
    years,
    period,
    resolution,
    steps,
    h: years / steps,
    stride: Math.ceil(steps / 1800),
  };
}

function frameFrom(snap, initial, time, step, budget = [0, 0, 0, 0]) {
  requireInput(
    snap.every(Number.isFinite),
    'Non-finite result. Check initial conditions and resolution.',
  );
  const energy = snap[0],
    angular = Array.from(snap.slice(1, 4));
  const work = budget[3],
    impulse = Array.from(budget.slice(0, 3));
  const dE = (energy - initial[0] - work) / Math.abs(initial[0]);
  const dL =
    Math.hypot(...angular.map((x, i) => x - initial[i + 1] - impulse[i])) /
    Math.hypot(...initial.slice(1, 4));
  requireInput(
    Number.isFinite(dE) && Number.isFinite(dL),
    'Undefined relative conservation diagnostic.',
  );
  const bodies = [];
  for (let i = 4; i < snap.length; i += 10) {
    const data = snap.subarray(i, i + 10);
    bodies.push({ row: Array.from(data.subarray(0, 7)), a: data[7], e: data[8], i: data[9] });
  }
  return { time, step, energy, angular, dE, dL, work, impulse, bodies };
}

export function simulate({ System, Adaptive }, state, settings, factor = 1, progress = () => {}) {
  const { steps, h, stride, years, solver, stopAU } = settings;
  const adaptive = solver === 'adaptive';
  const tolerance = settings.tolerance / (factor === 1 ? 1 : 10);
  const radii = state.radii ?? state.rows.map(() => 0);
  const system = adaptive
    ? new Adaptive(state.rows.flat(), tolerance, radii, stopAU)
    : new System(state.rows.flat());
  try {
    if (settings.drive) system.enable_type_ii();
    const initial = system.snapshot();
    const frames = [frameFrom(initial, initial, 0, 0)];
    for (let count = 0; count < steps; ) {
      const advance = Math.min(steps - count, stride);
      count += advance;
      const target = count === steps ? years : count * h;
      let time = target;
      if (adaptive) {
        // Short encounter experiments retain internal steps around the passage.
        do {
          const details = steps <= 1800 && frames.length < 4000;
          time = system.until(target, h / factor, details);
          if (time === target || system.stopped() || time - frames.at(-1).time < (0.99 * h) / factor)
            frames.push(frameFrom(system.snapshot(), initial, time, system.steps(), system.budget()));
        } while (time < target && !system.stopped());
      } else {
        system.advance(advance * factor, h / factor);
        frames.push(frameFrom(system.snapshot(), initial, time, count * factor));
      }
      if (adaptive && system.stopped()) break;
      if (frames.length % 40 === 0) progress(count / steps);
    }
    if (!adaptive) return { frames, stats: { steps: steps * factor } };
    const event = (data) => {
      const [time, i, j, distance, speed, step] = data;
      return { time, i, j, distance, speed, step };
    };
    const raw = system.closest(),
      closest = event(raw);
    const stop = system.stopped() ? event(system.stop()) : null;
    if (stop)
      stop.kind = system.at_cutoff()
        ? 'migration endpoint'
        : radii[stop.i] + radii[stop.j] >= stopAU
          ? 'contact'
          : 'threshold';
    const position = frames.findIndex((f) => f.time >= closest.time);
    if (position >= 0 && frames[position].time !== closest.time) {
      frames.splice(
        position,
        0,
        frameFrom(raw.subarray(10), initial, closest.time, closest.step, raw.subarray(6, 10)),
      );
    }
    if (position >= 0) frames[position].closest = true;
    if (stop) frames.at(-1).stop = stop.kind;
    const stats = {
      closest,
      stop,
      tolerance,
      steps: system.steps(),
      rejected: system.rejected(),
      minStep: system.min_step(),
    };
    return { frames, stats };
  } finally {
    system.free();
  }
}

export function integrate(System, state, settings, factor = 1) {
  return simulate({ System }, state, settings, factor).frames;
}

// A stop or an interior minimum is generally off the regular time grid.
// Compare like events without interpolating either trajectory.
export function compareEvents(base, refined) {
  if (!base.closest || !refined) return;
  const left = base.stop ?? base.closest,
    right = refined.stop ?? refined.closest;
  if (left.kind !== right.kind || left.i !== right.i || left.j !== right.j) {
    return { matched: false };
  }
  return {
    matched: true,
    kind: left.kind ?? 'minimum',
    i: left.i,
    j: left.j,
    time: Math.abs(left.time - right.time),
    distance: Math.abs(left.distance - right.distance),
    speed: Math.abs(left.speed - right.speed),
  };
}

export function maxOffset(base, fine) {
  const matched = new Map(fine.map((f) => [f.time, f.bodies]));
  let max = null;
  for (const { time, bodies: a } of base) {
    const b = matched.get(time);
    if (!b || time === 0) continue;
    for (let i = 1; i < a.length; i++) {
      const d = (j) => a[i].row[j] - a[0].row[j] - (b[i].row[j] - b[0].row[j]);
      max = Math.max(max, Math.hypot(d(1), d(2), d(3)));
    }
  }
  return max;
}
