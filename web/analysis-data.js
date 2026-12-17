// Samples contain reduced distributions. The Cartesian state remains authoritative.
// The final bin in each pair collects all values at or above the upper edge.
export const axes = {
  radial: {
    step: 0.1,
    bins: 40,
    name: 'Cylindrical radius (AU)',
    units: 'M⊕ / AU²',
    layers: ['Rocky origin', 'Icy origin'],
  },
  eccentricity: {
    step: 0.005,
    bins: 24,
    name: 'Osculating eccentricity',
    units: 'Share of class (%)',
    layers: ['Protoplanets', 'Packets'],
  },
  inclination: {
    step: 0.1,
    bins: 30,
    name: 'Inclination (°)',
    units: 'Share of class (%)',
    layers: ['Protoplanets', 'Packets'],
  },
};
export function profile(rows, years, star, budget, jumps) {
  const point = {
    years,
    star,
    budget: Array.from(budget),
    jumps: Array.from(jumps),
    minR: null,
    minQ: null,
  };
  for (const [key, { bins }] of Object.entries(axes))
    point[key] = [Array(bins + 1).fill(0), Array(bins + 1).fill(0)];
  const bin = (key, value) => Math.min(axes[key].bins, Math.floor(value / axes[key].step));
  for (let j = 0; j < rows.length; j += 10) {
    const [, cls, m, ice, x, y, z, u, v, w] = rows.slice(j, j + 10);
    const r = Math.hypot(x, y, z);
    const mu = 4 * Math.PI ** 2 * (1 + 3.0034896e-6 * (star + m));
    const hx = y * w - z * v,
      hy = z * u - x * w,
      hz = x * v - y * u;
    const inc = (180 / Math.PI) * Math.atan2(Math.hypot(hx, hy), hz);
    const e = Math.hypot(
      (v * hz - w * hy) / mu - x / r,
      (w * hx - u * hz) / mu - y / r,
      (u * hy - v * hx) / mu - z / r,
    );
    const q = (hx * hx + hy * hy + hz * hz) / (mu * (1 + e));
    const k = bin('radial', Math.hypot(x, y));
    point.radial[0][k] += m - ice;
    point.radial[1][k] += ice;
    point.eccentricity[cls % 2][bin('eccentricity', e)]++;
    point.inclination[cls % 2][bin('inclination', inc)]++;
    point.minR = Math.min(point.minR ?? Infinity, r);
    point.minQ = Math.min(point.minQ ?? Infinity, q);
  }
  return point;
}

export function validProfile(p) {
  const vector = (arr, n) => Array.isArray(arr) && arr.length === n && arr.every(Number.isFinite);
  if (
    !p ||
    !Number.isFinite(p.years) ||
    !Number.isFinite(p.star) ||
    !vector(p.budget, 4) ||
    !vector(p.jumps, 4)
  )
    return false;
  if (p.star < 0 || p.star > 24.81 + 1e-9) return false;
  if (![p.minR, p.minQ].every((x) => x === null || (Number.isFinite(x) && x >= 0))) return false;
  for (const [key, { bins }] of Object.entries(axes)) {
    if (
      !Array.isArray(p[key]) ||
      p[key].length !== 2 ||
      !p[key].every(
        (a) =>
          vector(a, bins + 1) && a.every((x) => x >= 0 && (key === 'radial' || Number.isSafeInteger(x))),
      )
    )
      return false;
  }
  return Math.abs(p.radial.flat().reduce((sum, m) => sum + m, p.star) - 24.81) < 1e-8;
}

export function histogram(point, key) {
  const { step, bins } = axes[key];
  return point[key].map((layer) => {
    const total = layer.reduce((x, y) => x + y, 0);
    return layer
      .slice(0, bins)
      .map((x, i) =>
        key === 'radial' ? x / (Math.PI * (2 * i + 1) * step * step) : (100 * x) / Math.max(1, total),
      );
  });
}

export const isCore = (id) => id >= 1 && (id <= 66 || (id > 3402 && id <= 3411));
const initialMass = (id) => (id <= 66 ? 0.025 : id <= 3402 ? 0.0025 : id <= 3411 ? 0.1 : 0.01);

// Each branch retains its own ordered list of transfers until it is absorbed.
// A donor may already include the mass of earlier captures.
export function lineage(events) {
  const bodies = new Map();
  for (let id = 1; id <= 4803; id++) {
    const m = initialMass(id);
    bodies.set(id, { id, m, initial: m, ice: id > 3402 ? m : 0, children: [], into: null });
  }
  const host = { id: 0, m: 0, initial: 0, ice: 0, children: [], into: null };
  bodies.set(0, host);
  for (let i = 0; i < events.length; i += 8) {
    const [years, to, from, m, remnant, ice, distance, speed] = events.slice(i, i + 8);
    const parent = bodies.get(to),
      child = bodies.get(from);
    if (
      !parent ||
      !child ||
      child.into !== null ||
      parent.into !== null ||
      to === from ||
      from === 0 ||
      (to !== 0 && !isCore(to)) ||
      Math.abs(m - child.m) > 1e-9 ||
      Math.abs(ice - child.ice) > 1e-9
    )
      throw Error('Inconsistent transfer history.');
    child.into = to;
    parent.m += m;
    parent.ice += ice;
    if (to !== 0 && Math.abs(parent.m - remnant) > 1e-9) throw Error('Unexpected remnant mass.');
    parent.children.push({ years, child, after: parent.m, distance, speed });
  }
  return [...bodies.values()]
    .filter((b) => b.into === null && (isCore(b.id) || (!b.id && b.m > 0)))
    .sort((a, b) => b.m - a.m);
}

export function statistics(values) {
  if (!values.length || !values.every(Number.isFinite)) throw Error('Expected finite observations.');
  const sorted = [...values].sort((a, b) => a - b);
  const mean = values.reduce((s, x) => s + x, 0) / values.length;
  const sd =
    values.length === 1
      ? null
      : Math.sqrt(values.reduce((s, x) => s + (x - mean) ** 2, 0) / (values.length - 1));
  const quantile = (q) => {
    const at = q * (sorted.length - 1),
      lo = Math.floor(at);
    return sorted[lo] + (sorted[Math.ceil(at)] - sorted[lo]) * (at - lo);
  };
  return {
    n: values.length,
    mean,
    sd,
    min: sorted[0],
    p25: quantile(0.25),
    median: quantile(0.5),
    p75: quantile(0.75),
    max: sorted.at(-1),
  };
}

export function observations(records, days, key, paired = false) {
  const coarse = new Map(records.filter((r) => r.days === days * 2).map((r) => [r.seed, r]));
  return records
    .filter((r) => r.days === days)
    .map((r) => {
      if (!paired) return r[key];
      if (!coarse.has(r.seed)) throw Error('Missing matching coarser run.');
      return r[key] - coarse.get(r.seed)[key];
    });
}

// The tightest symmetric order-statistic interval with at least 95%
// coverage of the population median, for independent draws. Ties make
// the sign test conservative. Fewer than six draws cannot attain 95%.
export function medianInterval(values) {
  const n = values.length;
  const sorted = [...values].sort((a, b) => a - b);
  let term = 2 ** -n,
    tail = term,
    interval = null;
  for (let i = 0; i < n / 2 && 2 * tail <= 0.05; i++) {
    interval = { low: sorted[i], high: sorted[n - 1 - i], coverage: 1 - 2 * tail };
    term *= (n - i) / (i + 1);
    tail += term;
  }
  return interval;
}
