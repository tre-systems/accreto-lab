import test from 'node:test';
import assert from 'node:assert/strict';
import { imported, System } from './runs.mjs';
import {
  validate,
  schema,
  importState,
  synthetic,
  presets,
  integrate,
  maxOffset,
  plan,
} from '../dist/model.js';

test('input elements agree with Rust osculating elements in a tilted system', () => {
  const state = synthetic(presets.warm);
  const initial = integrate(System, state, plan(state, 1, 512))[0];
  presets.warm.planets.forEach((p, i) => {
    const { a, e, i: inc } = initial.bodies[i + 1];
    for (const [value, expected] of [
      [a, p[2]],
      [e, p[3]],
      [inc, p[4]],
    ])
      assert.ok(Math.abs(value - expected) < 1e-12);
  });
  for (let k = 1; k <= 6; k++)
    assert.ok(Math.abs(state.rows.reduce((s, r) => s + r[k] * r[0], 0)) < 1e-17);
});

test('restart preserves full state and source clocks through JSON', () => {
  assert.equal(imported.rows.length, 16);
  assert.equal(imported.source.omitted, 125);
  assert.equal(imported.source.age_myr, 4.591700000002202);
  assert.ok(Math.abs(imported.source.orbital_years - 64.532) < 1e-9);
  const settings = plan(imported, 2, 256);
  const frames = integrate(System, imported, settings);
  const first = frames[500];
  const checkpoint = {
    schema,
    state: { ...imported, epoch: first.time, rows: first.bodies.map((b) => b.row) },
  };
  const state = importState(JSON.parse(JSON.stringify(checkpoint)));
  assert.deepEqual(state.source, imported.source);
  const rest = integrate(System, state, {
    ...settings,
    steps: settings.steps - first.step,
    years: settings.years - first.time,
  });
  assert.deepEqual(rest.at(-1).bodies, frames.at(-1).bodies);
});

test('refined worker reaches the same epochs, including a partial output interval', () => {
  const state = synthetic(presets.warm),
    settings = plan(state, 24, 256);
  const base = integrate(System, state, settings),
    fine = integrate(System, state, settings, 2);
  assert.deepEqual(
    base.map((f) => f.time),
    fine.map((f) => f.time),
  );
  assert.equal(fine.at(-1).step, settings.steps * 2);
  assert.equal(fine.at(-1).time, 24);
  assert.ok(maxOffset(base, fine) < 1e-4);
});

test('malformed data and excessive work are rejected', () => {
  assert.throws(() => plan(imported, 1e12, 1024));
  assert.throws(() => validate({ ...imported, rows: [[0], [0]] }));
  assert.throws(() => synthetic({ ...presets.warm, planets: [['Test', 1, 1, 1.2, 0, 0, 0, 0]] }));
  assert.throws(() => importState({ cutoff: {} }));
  assert.throws(() => importState({ schema, state: { ...imported, source: { kind: 'accreto' } } }));
});
