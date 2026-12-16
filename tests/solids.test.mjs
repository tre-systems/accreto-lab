import { test } from 'node:test';
import assert from 'node:assert/strict';
import './runs.mjs';
import { Solids, Growth, disk_state, initial_disk } from '../dist/lab.js';
import { metrics, differences, reference } from '../dist/study.js';

test('Kepler conversion, initial mass, deterministic restart and exact epoch matching', () => {
  const rows = disk_state(2005),
    elements = initial_disk(2005);
  for (let i = 0; i < 4803; i++) {
    const [id, c, m, ice, x, y, z, u, v, w] = rows.subarray(10 * i, 10 * i + 10);
    const r = Math.hypot(x, y, z),
      mu = 4 * Math.PI ** 2 * (1 + m * 3.0034896e-6);
    const a = 1 / (2 / r - (u * u + v * v + w * w) / mu);
    const ecc = Math.hypot(1 - r / a, (x * u + y * v + z * w) / Math.sqrt(mu * a));
    assert.ok(Math.abs(a - elements[i * 8 + 2]) < 1e-12 && Math.abs(ecc - elements[i * 8 + 3]) < 1e-12);
    assert.equal(id, i + 1);
    assert.equal(ice, c >= 2 ? m : 0);
  }
  const d = new Solids(rows, 0, 0, true, true);
  const initial = metrics(d.rows(), true, 0, 0);
  assert.equal(initial.cores, 75);
  assert.equal(initial.packets, 4728);
  assert.equal(differences(initial), null);
  d.advance(0.1, 8, 4);
  const restarted = new Solids(d.rows(), d.time(), d.gain(), true, true);
  restarted.restore_clock(d.clock_error());
  for (const run of [d, restarted]) {
    run.advance(0.1, 8, 1000);
    assert.equal(run.time(), 0.1);
  }
  assert.deepEqual(d.rows(), restarted.rows());
  assert.deepEqual(d.drain(), restarted.drain());
  assert.throws(() => d.advance(0.05, 8, 1));
  assert.throws(() => new Solids([...rows.slice(0, 10), ...rows.slice(0, 10)], 0, 0, true, true));
  d.free();
  restarted.free();
});

test('perfect mergers conserve momentum and composition. Tracers cannot merge with one another', () => {
  const p = [8, 0, 0.025, 0, 1, 0, 0, 0, 6, 0],
    q = [4, 3, 0.01, 0.01, 1.000001, 0, 0, 0.1, 6, 0];
  const d = new Solids([...p, ...q], 0, 0, true, true);
  const [id, c, m, ice, x, , , vx] = d.rows();
  assert.equal(id, 8);
  assert.equal(c, 0);
  assert.equal(ice, 0.01);
  assert.ok(
    Math.abs(m - 0.035) < 1e-14 &&
      Math.abs(m * x - (0.025 + 0.01 * q[4])) < 1e-14 &&
      Math.abs(m * vx - 0.001) < 1e-14,
  );
  assert.deepEqual([...d.drain().slice(0, 4)], [0, 8, 4, 0.01]);
  const mutual = new Solids([...q, 5, 3, 0.01, 0.01, 1.00000101, 0, 0, 0, 6, 0], 0, 0, false, true);
  mutual.advance(0.1, 8, 100);
  assert.equal(mutual.rows().length, 20);
  assert.equal(mutual.drain().length, 0);
  const disabled = new Solids([...p, ...q], 0, 0, true, false);
  assert.equal(disabled.rows().length, 20);
  for (const run of [d, mutual, disabled]) run.free();
});

test('statistical disk accounts for every packet, gives Table 2 residuals and replays by seed', () => {
  const d = new Growth(2005),
    again = new Growth(2005);
  const absorbed = new Set();
  let star = 0;
  for (const ref of reference) {
    d.advance(ref.years, 500);
    const s = metrics(d.rows(), false, ref.years, d.gain());
    const diff = differences(s);
    assert.equal(s.cores, 75);
    assert.equal(diff.cores, 75 - ref.cores);
    const events = d.drain();
    for (let k = 0; k < events.length; k += 5) {
      const [time, to, id, m] = events.subarray(k, k + 5);
      assert.ok(time <= ref.years && !absorbed.has(id));
      absorbed.add(id);
      if (!to) star += m;
    }
    assert.equal(star, d.gain());
    assert.equal(absorbed.size + s.packets, 4728);
    if (ref.scenario === 'V') {
      assert.ok(Math.abs(diff.solid - 9.33) < 1e-9);
      assert.equal(s.packets, 282);
    }
  }
  again.advance(3e6, 500);
  assert.deepEqual(again.rows(), d.rows());
  d.free();
  again.free();
});
