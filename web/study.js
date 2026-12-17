import { validProfile, profile, isCore } from './analysis-data.js';
// Published comparison targets. The evolution kernels have no access to these values.
export const reference = [
  [100000, 'I', 24.4, 0.22, 56, 3863, 0.2],
  [250000, 'II', 23.7, 0.33, 51, 3312, 0.24],
  [500000, 'III', 22.9, 0.52, 40, 2660, 0.32],
  [1000000, 'IV', 20.6, 0.91, 29, 1341, 0.51],
  [3000000, 'V', 14.6, 1.28, 19, 499, 0.7],
].map(([years, scenario, solid, largest, cores, packets, fraction]) => ({
  years,
  scenario,
  solid,
  largest,
  cores,
  packets,
  fraction,
}));
export const keys = ['solid', 'largest', 'cores', 'packets', 'fraction'];
export const units = [
  'solid_ME',
  'largest_ME',
  'protoplanets',
  'super_planetesimals',
  'protoplanet_mass_fraction',
];
export const schema = 'accreto-lab/solids-v1';
export function metadata(cfg, revision, target) {
  return {
    schema,
    settings: cfg,
    revision,
    model: cfg.direct
      ? 'Fogg & Nelson (2005) pre-giant, Kepler split, ' + cfg.solver
      : 'Thommes et al. (2003) statistical approximation, fixed cores',
    countBasis: 'Table 1 zones, 4728 super-planetesimals, printed total 4278',
    columns: cfg.direct
      ? [
          'id',
          'originClass',
          'mass_ME',
          'ice_ME',
          'x_AU',
          'y_AU',
          'z_AU',
          'vx_AU_yr',
          'vy_AU_yr',
          'vz_AU_yr',
        ]
      : ['id', 'originClass', 'mass_ME', 'ice_ME', 'a_AU'],
    classes: ['rocky protoplanet', 'rocky packet', 'icy protoplanet', 'icy packet'],
    eventColumns: cfg.direct
      ? [
          'yr',
          'receiver_id',
          'absorbed_id',
          'mass_ME',
          'remnant_ME',
          'ice_ME',
          'distance_AU',
          'speed_AU_yr',
        ]
      : ['yr', 'receiver_id', 'absorbed_id', 'mass_ME', 'ice_ME'],
    frame: cfg.direct
      ? 'host-relative XYZ, receiver 0 is host'
      : 'fixed annuli, no phase, receiver 0 is host',
    target,
  };
}

// Eccentricity vector, including any hyperbolic orbits in the mass census.
function eccentricitySquared(rows, i, star) {
  const x = rows[i + 4],
    y = rows[i + 5],
    z = rows[i + 6],
    u = rows[i + 7],
    v = rows[i + 8],
    w = rows[i + 9];
  const mu = 4 * Math.PI ** 2 * (1 + 3.0034896e-6 * (star + rows[i + 2]));
  const rv = (x * u + y * v + z * w) / mu;
  const f = (u * u + v * v + w * w) / mu - 1 / Math.hypot(x, y, z);
  return (x * f - u * rv) ** 2 + (y * f - v * rv) ** 2 + (z * f - w * rv) ** 2;
}

export function metrics(rows, direct, years, star) {
  const sumE = [0, 0];
  let cores = 0,
    packets = 0,
    largest = 0,
    solid = 0,
    embryos = 0;
  for (let i = 0; i < rows.length; i += direct ? 10 : 5) {
    const m = rows[i + 2];
    if (direct) sumE[rows[i + 1] % 2] += eccentricitySquared(rows, i, star);
    solid += m;
    if (rows[i + 1] % 2) packets++;
    else {
      cores++;
      embryos += m;
      largest = Math.max(largest, m);
    }
  }
  const balance = solid + star - 24.81;
  if (!Number.isFinite(balance) || Math.abs(balance) > 1e-8)
    throw Error('Disk mass budget failed. Check the initial state.');
  const rms = direct
    ? {
        coreE: Math.sqrt(sumE[0] / Math.max(1, cores)),
        packetE: Math.sqrt(sumE[1] / Math.max(1, packets)),
      }
    : {};
  if (direct && ![rms.coreE, rms.packetE].every(Number.isFinite))
    throw Error('Invalid orbital elements.');
  return {
    years,
    solid,
    largest,
    cores,
    packets,
    fraction: solid ? embryos / solid : 0,
    star,
    balance,
    ...rms,
  };
}

export function differences(result) {
  const target = reference.find((r) => r.years === result.years);
  if (!target) return null;
  return Object.fromEntries(keys.map((k) => [k, result[k] - target[k]]));
}

export function verifyCheckpoint(data) {
  const { settings, history, rows, events, steps, revision } = data;
  const invalid = () => {
    throw Error(
      'Expected a direct disk checkpoint with a consistent epoch, IDs, settings and mass budget.',
    );
  };
  if (
    data.schema !== schema ||
    settings?.direct !== true ||
    (settings.solver !== undefined && !['hybrid', 'shared'].includes(settings.solver)) ||
    (settings.search !== undefined && !['auto', 'cpu', 'gpu'].includes(settings.search)) ||
    typeof revision !== 'string' ||
    !/^(local|[a-f0-9]{40}(-dirty)?)$/.test(revision) ||
    !Number.isFinite(data.carry) ||
    !Array.isArray(data.eventColumns) ||
    data.eventColumns.length !== 8 ||
    data.eventColumns.some((x) => typeof x !== 'string' || !/^[a-zA-Z_]+$/.test(x)) ||
    !Number.isSafeInteger(steps) ||
    steps < 0 ||
    !Number.isInteger(settings.seed) ||
    settings.seed < 0 ||
    settings.seed > 4294967295 ||
    ![0.125, 0.25, 0.5, 1, 2, 4, 8].includes(settings.days) ||
    ![settings.drag, settings.accrete].every((x) => typeof x === 'boolean') ||
    !Array.isArray(history) ||
    !history.length ||
    history[0].years !== 0 ||
    !Array.isArray(rows) ||
    rows.length % 10 ||
    rows.length > 48030 ||
    !Array.isArray(events) ||
    events.length % 8 ||
    events.length / 8 + rows.length / 10 !== 4803 ||
    ![...rows, ...events].every(Number.isFinite)
  )
    invalid();
  let last = -1;
  for (const r of history) {
    if (
      ![r.years, ...keys.map((k) => r[k]), r.star, r.balance].every(Number.isFinite) ||
      r.years <= last ||
      r.years > 3e6 ||
      Math.abs(r.solid + r.star - 24.81) > 1e-8
    )
      invalid();
    last = r.years;
  }
  const end = history.at(-1);
  if (data.initialRows !== undefined) {
    const initial = data.initialRows;
    if (!Array.isArray(initial) || initial.length !== 48030 || !initial.every(Number.isFinite))
      invalid();
    const ids = new Set();
    for (let i = 0; i < initial.length; i += 10) {
      const id = initial[i];
      if (!Number.isSafeInteger(id) || id < 1 || id > 4803 || ids.has(id)) invalid();
      ids.add(id);
      const cls = id <= 66 ? 0 : id <= 3402 ? 1 : id <= 3411 ? 2 : 3;
      if (
        initial[i + 1] !== cls ||
        initial[i + 2] !== [0.025, 0.0025, 0.1, 0.01][cls] ||
        initial[i + 3] !== (cls > 1 ? initial[i + 2] : 0)
      )
        invalid();
    }
  }
  if (data.profiles !== undefined) {
    if (
      !Array.isArray(data.profiles) ||
      data.profiles.length === 0 ||
      data.profiles.some(
        (p, i) => !validProfile(p) || p.years < 0 || (i && p.years <= data.profiles[i - 1].years),
      ) ||
      data.profiles.at(-1).years !== end.years ||
      Math.abs(data.profiles.at(-1).star - end.star) > 1e-9
    )
      invalid();
    let i = 0,
      cores = 75,
      packets = 4728,
      gain = 0;
    for (const sample of data.profiles) {
      while (i < events.length && events[i] <= sample.years) {
        if (events[i + 1] === 0) gain += events[i + 3];
        if (isCore(events[i + 2])) cores--;
        else packets--;
        i += 8;
      }
      const total = (layer) => layer.reduce((s, x) => s + x, 0);
      if (
        Math.abs(gain - sample.star) > 1e-9 ||
        [sample.inclination, sample.eccentricity].some(
          (dist) => total(dist[0]) !== cores || total(dist[1]) !== packets,
        )
      )
        invalid();
    }
    const final = data.profiles.at(-1);
    const check = profile(rows, end.years, end.star, final.budget, final.jumps);
    const finalMass = final.radial.flat();
    if (
      ['minQ', 'minR'].some((key) => Math.abs(check[key] - final[key]) > 1e-9) ||
      check.radial.flat().some((x, i) => Math.abs(x - finalMass[i]) > 1e-9)
    )
      invalid();
  }
  if (Math.abs(data.carry) > end.years * Number.EPSILON) invalid();
  const budget = metrics(rows, true, end.years, end.star);
  if (
    [...keys, 'coreE', 'packetE'].some(
      (k) => !Number.isFinite(end[k]) || Math.abs(budget[k] - end[k]) > 1e-9,
    )
  )
    invalid();
  // Replay mass transfers by ID, including the material swept up by a later remnant.
  const ledger = new Map();
  for (let id = 1; id <= 4803; id++) {
    const cls = id <= 66 ? 0 : id <= 3402 ? 1 : id <= 3411 ? 2 : 3;
    const m = [0.025, 0.0025, 0.1, 0.01][cls];
    ledger.set(id, { cls, m, ice: cls >= 2 ? m : 0 });
  }
  let star = 0,
    time = 0;
  for (let i = 0; i < events.length; i += 8) {
    const [t, to, from, m, remnant, ice] = events.slice(i, i + 6);
    const body = ledger.get(from),
      dest = ledger.get(to);
    if (
      t < time ||
      t > last ||
      from === to ||
      !body ||
      Math.abs(body.m - m) > 1e-10 ||
      Math.abs(body.ice - ice) > 1e-10
    )
      invalid();
    if (to === 0) {
      star += m;
    } else {
      if (!dest || dest.cls % 2 || !settings.accrete) invalid();
      dest.m += m;
      dest.ice += ice;
      if (Math.abs(dest.m - remnant) > 1e-10) invalid();
    }
    ledger.delete(from);
    time = t;
  }
  if (Math.abs(star - end.star) > 1e-9) invalid();
  for (let i = 0; i < rows.length; i += 10) {
    const body = ledger.get(rows[i]);
    if (
      !body ||
      body.cls !== rows[i + 1] ||
      Math.abs(rows[i + 2] - body.m) > 1e-10 ||
      Math.abs(rows[i + 3] - body.ice) > 1e-10
    )
      invalid();
    ledger.delete(rows[i]);
  }
  return data;
}
