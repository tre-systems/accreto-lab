import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import './runs.mjs';
import { Solids, disk_state } from '../dist/lab.js';
import { verifyCheckpoint, differences, keys } from '../dist/study.js';
import {
  axes,
  histogram,
  lineage,
  medianInterval,
  observations,
  profile,
  statistics,
  validProfile,
} from '../dist/analysis-data.js';

const read = (file) => JSON.parse(readFileSync('dist/' + file));
const sum = (arr) => arr.reduce((s, x) => s + x, 0);
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

test('surface densities integrate to the surviving rocky and icy masses including overflow', () => {
  const system = new Solids(disk_state(2005), 0, 0, true, true);
  const rows = system.rows();
  const p = profile(rows, 0, 0, system.orbital_budget(), system.transfer_budget());
  assert.ok(validProfile(p));
  assert.ok(p.minR > 0.37 && p.minQ <= p.minR);
  const density = histogram(p, 'radial');
  const step = axes.radial.step;
  for (const [k, expected] of [9.99, 14.82].entries()) {
    const mass = sum(density[k].map((v, i) => v * Math.PI * (2 * i + 1) * step ** 2));
    assert.ok(Math.abs(mass + p.radial[k].at(-1) - expected) < 1e-9);
    const n = k ? 4728 : 75;
    for (const key of ['eccentricity', 'inclination']) {
      assert.equal(sum(p[key][k]), n);
      assert.ok(Math.abs(sum(histogram(p, key)[k]) + (100 * p[key][k].at(-1)) / n - 100) < 1e-9);
    }
  }
  p.radial[0][2] += 0.1;
  assert.ok(!validProfile(p));
  system.free();
});

test('nested transfers preserve original IDs and composition through capture by the star', () => {
  const tree = lineage([
    1, 3403, 67, 0.0025, 0.1025, 0, 0.0001, 1, 2, 2, 3403, 0.1025, 0.1275, 0.1, 0.0002, 2, 3, 0, 2,
    0.1275, 332946, 0.1, 0.1, 14,
  ]);
  const host = tree.find((b) => !b.id);
  assert.equal(host.ice, 0.1);
  assert.equal(host.m, 0.1275);
  const rocky = host.children[0].child;
  assert.equal(rocky.initial, 0.025);
  const icy = rocky.children[0].child;
  assert.equal(icy.ice, 0.1);
  assert.equal(icy.children[0].child.id, 67);
  assert.ok(!tree.some((b) => [3403, 2].includes(b.id)));
  assert.throws(() => lineage([1, 1, 67, 0.01, 0.035, 0, 0, 1]));
});

test('statistics interpolate quartiles, use sample SD and pair by seed', () => {
  assert.deepEqual(statistics([4, 1, 2, 3]), {
    n: 4,
    mean: 2.5,
    sd: Math.sqrt(5 / 3),
    min: 1,
    p25: 1.75,
    median: 2.5,
    p75: 3.25,
    max: 4,
  });
  assert.equal(statistics([5]).sd, null);
  assert.equal(medianInterval([1, 2, 3, 4, 5]), null);
  assert.deepEqual(medianInterval([6, 1, 7, 3, 2, 8, 5, 4, 10, 9]), {
    low: 2,
    high: 9,
    coverage: 1 - 22 / 1024,
  });
  const runs = [
    [2, 8, 50],
    [1, 8, 60],
    [3, 8, 20],
    [1, 4, 56],
    [2, 4, 51],
  ].map(([seed, days, cores]) => ({ seed, days, cores }));
  assert.deepEqual(observations(runs, 4, 'cores', true), [-4, 1]);
  assert.throws(() => observations(runs.slice(1), 4, 'cores', true));
});

test('isolated orbital controls report IAS15, circular torque and sink timing separately', () => {
  const { orbits, sink, crossing } = read('drift.json');
  assert.equal(orbits.length, 120);
  assert.equal(orbits.filter((x) => x.years === 100000).length, 15);
  for (const orbit of orbits) {
    assert.ok(Math.abs(orbit.lab - orbit.ias15) < 1e-7);
    if (orbit.e) assert.equal(orbit.circular, null);
    else assert.ok(Math.abs(orbit.ias15 - orbit.circular) < 1e-9);
  }
  for (const [rows, key] of [
    [sink, 'ias15'],
    [crossing, 'circular'],
  ]) {
    assert.deepEqual(
      rows.map((r) => r.days),
      [8, 4, 2],
    );
    const err = rows.map((r) => Math.abs(r.lab - r[key]));
    assert.ok(err[0] > err[1] && err[1] > err[2]);
  }
  assert.ok(crossing[0].circular > 227337 && crossing[0].circular < 227338);
});

test('study checkpoints verify both checksums, profile populations, jump budgets and paired initial conditions', () => {
  const study = read('ensemble/index.json');
  assert.deepEqual(
    [8, 4, 2].map((days) => study.runs.filter((r) => r.days === days).length),
    [10, 5, 3],
  );
  assert.equal(new Set(study.runs.map((r) => r.id)).size, 18);
  for (const [path, expected] of Object.entries(study.sources))
    assert.match(expected, /^[a-f0-9]{64}$/, path);
  const initial = new Map();
  const csv = readFileSync('dist/ensemble/runs.csv', 'utf8').trim().split('\n').slice(1);
  assert.equal(csv.length, 18);
  for (const [index, r] of study.runs.entries()) {
    assert.equal(r.years, 100000);
    assert.equal(r.id, r.seed + '-' + r.days);
    const compressed = readFileSync('dist/ensemble/' + r.id + '.json.gz');
    assert.equal(hash(compressed), r.sha256);
    const payload = gunzipSync(compressed);
    assert.equal(hash(payload), r.jsonSha256);
    const d = verifyCheckpoint(JSON.parse(payload));
    if (r.id === '2005-8')
      assert.equal(hash(readFileSync('dist/scenario-i.json', 'utf8').trim()), r.jsonSha256);
    assert.equal(d.settings.days, r.days);
    assert.equal(d.settings.seed, r.seed);
    assert.equal(d.history.length, 1001);
    assert.equal(d.profiles.length, 101);
    const fingerprint = hash(JSON.stringify(d.initialRows));
    if (initial.has(r.seed)) assert.equal(fingerprint, initial.get(r.seed));
    else initial.set(r.seed, fingerprint);
    const diff = differences(d.snapshot);
    const fields = csv[index].split(',').map(Number);
    assert.deepEqual(fields.slice(0, 3), [r.seed, r.days, r.years]);
    assert.deepEqual(
      fields.slice(-5),
      keys.map((k) => diff[k]),
    );
    for (const key of [...keys, 'star', 'years']) assert.equal(d.snapshot[key], r[key]);
    assert.equal(lineage(d.events).filter((b) => b.id).length, r.cores);
    for (const [j, p] of d.profiles.entries()) {
      assert.equal(p.years, 1000 * j);
      const census = d.history[10 * j];
      assert.equal(census.star, p.star);
      assert.ok(Math.abs(sum(p.radial.flat()) - census.solid) < 1e-8);
      assert.ok(p.minQ <= p.minR + 1e-12);
    }
    const last = d.profiles.at(-1);
    const solver = new Solids(d.rows, r.years, r.star, true, true);
    const measured = solver.orbital_budget();
    assert.ok(last.budget.every((x, i) => Math.abs(x - measured[i]) < 1e-9));
    solver.free();
    assert.ok(last.jumps.some((x) => x !== 0));
    d.profiles[1].eccentricity[0][0]++;
    assert.throws(() => verifyCheckpoint(d));
  }
  assert.equal(initial.size, 10);
  assert.equal(new Set(initial.values()).size, 10);
});

test('innermost packet comparison retains measured starting and final coordinates', () => {
  const trace = readFileSync('dist/inner-orbit.csv', 'utf8')
    .trim()
    .split('\n')
    .slice(1)
    .map((row) => row.split(',').map(Number));
  assert.equal(trace.length, 101);
  const runs = read('ensemble/index.json').runs;
  const closest = runs.reduce((a, b) => (a.minR < b.minR ? a : b));
  const disk = JSON.parse(gunzipSync(readFileSync('dist/ensemble/' + closest.id + '.json.gz')));
  for (const [i, [seed, days, id, t, r, a, e, q, ias, lab, circ]] of trace.entries()) {
    assert.equal(seed, closest.seed);
    assert.equal(days, closest.days);
    assert.equal(t, i * 1000);
    assert.equal(id, 2726);
    assert.ok(Math.abs(a * (1 - e) - q) < 1e-12);
    assert.ok(Math.abs(ias - lab) < 1e-6 && circ > 0);
    if (i === 0 || i === 100) {
      const rows = i === 0 ? disk.initialRows : disk.rows;
      const j = rows.findIndex((x, k) => k % 10 === 0 && x === id);
      assert.ok(j >= 0);
      assert.ok(Math.abs(Math.hypot(...rows.slice(j + 4, j + 7)) - r) < 1e-12);
      const v = Math.hypot(...rows.slice(j + 7, j + 10));
      const mu = 4 * Math.PI ** 2 * (1 + rows[j + 2] * 3.0034896e-6);
      assert.ok(Math.abs(a - 1 / (2 / r - (v * v) / mu)) < 1e-12);
      if (i === 0) assert.equal(ias, a);
      else assert.ok(Math.abs(r - closest.minR) < 1e-12);
    }
  }
});
