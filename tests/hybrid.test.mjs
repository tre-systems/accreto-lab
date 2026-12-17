import { test } from 'node:test';
import assert from 'node:assert/strict';
import './runs.mjs';
import { Solids, disk_state } from '../dist/lab.js';
import { encounterSearch } from '../dist/encounters.js';

// Independent brute force equivalent of the WGSL, without the Rust sweep.
function intersect(rects, n) {
  const out = new Uint32Array((rects.length - n) * 3);
  for (let j = n; j < rects.length; j++) {
    const q = rects[j];
    for (let i = 0; i < n; i++) {
      const p = rects[i];
      if (
        (p & 255) <= ((q >>> 8) & 255) &&
        (q & 255) <= ((p >>> 8) & 255) &&
        ((p >>> 16) & 255) <= q >>> 24 &&
        ((q >>> 16) & 255) <= p >>> 24
      )
        out[(j - n) * 3 + (i >>> 5)] |= 1 << (i % 32);
    }
  }
  return out;
}

test('integer packet screening preserves f64 coordinates across step boundaries and restarts', () => {
  const start = disk_state(2005);
  const cpu = new Solids(start, 0, 0, true, true);
  let d = new Solids(start, 0, 0, true, true);
  cpu.advance_hybrid(0.3, 8, 100);
  while (d.time() < 0.3) {
    const mask = intersect(d.encounter_boxes(0.3, 8), d.core_count());
    assert.deepEqual(mask, d.encounter_masks(0.3, 8));
    d.advance_screened(0.3, 8, mask);
    if (d.steps() === 5 && d.time() < 0.15) {
      const restart = new Solids(d.rows(), d.time(), d.gain(), true, true);
      restart.restore_clock(d.clock_error());
      d.free();
      d = restart;
    }
  }
  assert.equal(d.time(), 0.3);
  assert.deepEqual(d.rows(), cpu.rows());
  assert.deepEqual(d.drain(), cpu.drain());
  assert.throws(() => d.advance_hybrid(0.2, 8, 1));
  assert.throws(() => d.advance_screened(1, 8, new Uint32Array(3)));
  const invalid = d.encounter_masks(1, 8);
  invalid[2] |= 1 << 30;
  assert.throws(() => d.advance_screened(1, 8, invalid));
  assert.deepEqual(d.rows(), cpu.rows());
  cpu.free();
  d.free();
});

test('missing device, incorrect mask and mid-run device loss fall back without duplicating steps', async () => {
  const initial = disk_state(2005);
  const cpu = new Solids(initial, 0, 0, true, true);
  cpu.advance_hybrid(0.2, 8, 100);
  let calls = 0;
  for (const create of [
    async () => {
      throw Error('no adapter');
    },
    async () => () => new Uint32Array(3 * 4728),
    async () =>
      async (...args) => {
        if (++calls === 7) throw Error('lost');
        return intersect(...args);
      },
  ]) {
    const s = new Solids(initial, 0, 0, true, true);
    const search = await encounterSearch(s, 0.2, 8, 'gpu', create);
    while (s.time() < 0.2) await search.advance(0.2);
    assert.equal(search.report.backend, 'CPU');
    assert.ok(search.report.reason);
    assert.equal(s.steps(), cpu.steps());
    assert.deepEqual(s.rows(), cpu.rows());
    s.free();
  }
  assert.equal(calls, 7);
  cpu.free();
});

test('local replay resolves an impact in a disk large enough for recursive subdivision', () => {
  const impact = [
    1,
    0,
    0.025,
    0,
    1,
    0,
    0,
    0,
    2 * Math.PI,
    0,
    2,
    1,
    0.0025,
    0,
    1.0005,
    0,
    0,
    -0.6,
    2 * Math.PI,
    0,
  ];
  for (let j = 3; j <= 140; j++) impact.push(j, 1, 0.0025, 0, 2 + 0.01 * j, 0, 0, 0, 4, 0);
  const a = new Solids(impact, 0, 0, true, true);
  const b = new Solids(impact, 0, 0, true, true);
  a.advance(0.0012, 2, 10000);
  b.advance_hybrid(0.0012, 2, 10000);
  const hit = a.drain(),
    hybrid = b.drain();
  assert.equal(b.time(), 0.0012);
  assert.equal(hybrid.length, 8);
  assert.deepEqual(hybrid.slice(1, 6), hit.slice(1, 6));
  assert.ok(Math.abs(hybrid[0] - hit[0]) < 1e-8);
  assert.ok(Math.abs(hybrid[6] - hit[6]) < 1e-11);
  assert.equal(b.rows().length, 1390);
  a.free();
  b.free();
});

const Earth = 3.0034896e-6,
  G = 4 * Math.PI ** 2;
// Form the energy and angular momentum about the system barycentre.
// The final subtraction includes motion of the host. Rows put cores first.
function invariants(rows) {
  let e = 0,
    m = 1,
    px = 0,
    py = 0,
    pz = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    lx = 0,
    ly = 0,
    lz = 0;
  for (let i = 0; i < rows.length; i += 10) {
    const [, , earth, , x, y, z, u, v, w] = rows.subarray(i, i + 10),
      mass = earth * Earth;
    m += mass;
    rx += mass * x;
    ry += mass * y;
    rz += mass * z;
    px += mass * u;
    py += mass * v;
    pz += mass * w;
    lx += mass * (y * w - z * v);
    ly += mass * (z * u - x * w);
    lz += mass * (x * v - y * u);
    e += mass * (0.5 * (u * u + v * v + w * w) - G / Math.hypot(x, y, z));
    for (let j = 0; j < i && rows[j + 1] % 2 === 0; j += 10) {
      e -=
        (G * mass * rows[j + 2] * Earth) / Math.hypot(x - rows[j + 4], y - rows[j + 5], z - rows[j + 6]);
    }
  }
  return [
    e - (0.5 * (px * px + py * py + pz * pz)) / m,
    lx - (ry * pz - rz * py) / m,
    ly - (rz * px - rx * pz) / m,
    lz - (rx * py - ry * px) / m,
  ];
}
test('full disk conserves barycentric energy and angular momentum with drag and mergers off', () => {
  let previous = Infinity;
  for (const days of [8, 4, 2, 1]) {
    const d = new Solids(disk_state(2005), 0, 0, false, false);
    const [e, a, b, c] = invariants(d.rows());
    for (const [i, expected] of [e, a, b, c].entries())
      assert.ok(Math.abs(d.orbital_budget()[i] * Earth - expected) < 1e-16);
    let E = 0,
      L = 0;
    for (let j = 1; j <= 10; j++) {
      d.advance_hybrid(j / 10, days, 1000);
      const [f, u, v, w] = invariants(d.rows());
      E = Math.max(E, Math.abs((f - e) / e));
      L = Math.max(L, Math.hypot(u - a, v - b, w - c) / Math.hypot(a, b, c));
    }
    assert.equal(d.drain().length, 0);
    assert.ok(Math.max(E, L) < Math.min(5e-10, previous / 2));
    previous = Math.max(E, L);
    d.free();
  }
});

test('a pericentre between safe endpoints still triggers the first stellar crossing', () => {
  const r = 0.265,
    m = 0.0025;
  const mu = 4 * Math.PI ** 2 * (1 + m * 3.0034896e-6);
  for (const a of [0.3, 0.4, 0.52]) {
    for (const q of [0.08, 0.099, 0.1001]) {
      const e = 1 - q / a;
      const timeFromPeri = (radius) => {
        const angle = Math.acos((1 - radius / a) / e);
        return (angle - e * Math.sin(angle)) * Math.sqrt(a ** 3 / mu);
      };
      const vy = Math.sqrt(mu * a * (1 - e * e)) / r;
      const vx = -Math.sqrt(mu * (2 / r - 1 / a) - vy ** 2);
      const row = [1, 1, m, 0, r, 0, 0, vx, vy, 0];
      assert.ok(timeFromPeri(r) < 8 / 365.25);
      for (const method of ['advance', 'advance_hybrid']) {
        const d = new Solids(row, 0, 0, false, true);
        const initial = d.orbital_budget();
        d.track_transfers();
        d[method](8 / 365.25, 8, 2000);
        const events = d.drain();
        if (q < 0.1) {
          const expected = timeFromPeri(r) - timeFromPeri(0.1);
          assert.ok(expected + 2 * timeFromPeri(0.1) < 8 / 365.25);
          assert.equal(events.length, 8);
          assert.ok(Math.abs(events[0] - expected) < 1e-9);
          assert.ok(Math.abs(events[6] - 0.1) < 1e-11);
          assert.equal(d.gain(), m);
          assert.deepEqual([...d.orbital_budget()], [0, 0, 0, 0]);
          assert.ok(d.transfer_budget().every((x, i) => Math.abs(x + initial[i]) < 1e-10));
        } else {
          assert.equal(events.length, 0);
          assert.equal(d.gain(), 0);
        }
        d.free();
      }
    }
  }
});
