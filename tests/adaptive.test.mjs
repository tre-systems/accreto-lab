import { test } from 'node:test';
import assert from 'node:assert/strict';
import { System, imported } from './runs.mjs';
import { Adaptive } from '../dist/lab.js';
import { presets, plan, simulate, synthetic, maxOffset, compareEvents } from '../dist/model.js';

const state = synthetic(presets.flyby);
const run = (s, options = {}, years = 0.5, res = 256, factor = 1) =>
  simulate({ System, Adaptive }, s, plan(s, years, res, { solver: 'adaptive', ...options }), factor);

test('adaptive integration resolves a rejected Yoshida passage and brackets the minimum', () => {
  assert.throws(() => simulate({ System }, state, plan(state, 0.5, 128)), /Unresolved approach/);
  const { frames, stats } = run(state);
  assert.equal(stats.stop, null);
  assert.ok(stats.minStep < 1.2e-5);
  const k = frames.findIndex((f) => f.closest);
  assert.ok(k > 0 && k < frames.length - 1);
  assert.equal(frames[k].time, stats.closest.time);
  assert.ok(Math.abs(stats.closest.distance - 0.00013938431277) < 1e-12);
  const pair = frames[k].bodies.slice(1).map((b) => b.row);
  const delta = (i) => pair[0][i] - pair[1][i];
  assert.ok(Math.abs([1, 2, 3].reduce((v, i) => v + delta(i) * delta(i + 3), 0)) < 1e-12);
  assert.ok(Math.max(...frames.map((f) => Math.abs(f.dE))) < 1e-9);
  assert.ok(Math.max(...frames.map((f) => f.dL)) < 1e-10);
  for (let j = 1; j < frames.length; j++) assert.ok(frames[j].time > frames[j - 1].time);
  const finer = run(state, {}, 0.5, 256, 2);
  assert.ok(maxOffset(frames, finer.frames) < 1e-8);
  assert.equal(finer.stats.tolerance, 1e-12);
});

test('surface and distance stops preserve terminal samples, distinguish grazing and ignore output cadence', () => {
  const s = synthetic(presets.contact);
  const contact = run(s);
  const terminal = contact.frames.at(-1);
  assert.equal(terminal.stop, 'contact');
  assert.ok(Math.abs(terminal.time - 0.094002530924) < 1e-10);
  assert.ok(Math.abs(contact.stats.stop.distance - 0.0000852) < 1e-12);
  const threshold = run(s, { stopAU: 0.001 });
  assert.equal(threshold.stats.stop.kind, 'threshold');
  assert.ok(threshold.stats.stop.time < terminal.time);
  const stop = run(state, { stopAU: 0.00013939 }, 0.2, 64);
  assert.equal(stop.stats.stop.kind, 'threshold');
  assert.equal(run(state, { stopAU: 0.00013938 }, 0.2, 64).stats.stop, null);
  const sparse = run(state, { stopAU: 0.00013939 }, 20, 512);
  assert.ok(Math.abs(sparse.stats.stop.time - stop.stats.stop.time) < 1e-9);
  assert.throws(() => run(state, { stopAU: 0.1 }), /start at or inside/);
  assert.throws(() => run(state, { stopAU: -1 }), /non-negative/);
  assert.throws(() => run(state, { solver: 'fixed', drive: true }), /requires/);
});

test('Accreto radii survive the mass cut, a checkpoint can restart without changing the state', () => {
  assert.equal(imported.radii.length, 16);
  assert.ok(imported.radii.every((r) => r > 0));
  const initial = run(imported, {}, 0.01).frames.at(-1);
  const checkpoint = { ...imported, epoch: initial.time, rows: initial.bodies.map((b) => b.row) };
  const result = run(checkpoint, {}, 0.01);
  assert.deepEqual(result.frames[0].bodies, initial.bodies);
  assert.equal(result.frames[0].dE, 0);
});

test('gravity-only control and Type II work and angular impulse are separated', () => {
  const giant = synthetic(presets.migration);
  const off = run(giant, {}, 100, 64).frames.at(-1);
  assert.equal(off.work, 0);
  assert.ok(Math.abs(off.bodies[1].a - 5) < 1e-9);
  const on = run(giant, { drive: true }, 100, 64).frames.at(-1);
  assert.ok(on.bodies[1].a < 4.999);
  assert.ok(on.work < 0 && on.impulse[2] < 0);
  assert.ok(Math.abs(on.dE) < 1e-9 && on.dL < 1e-9);
});

test('isolated Type II passage agrees with the circular secular law at both resolutions', () => {
  const giant = synthetic(presets.migration);
  const predicted = ((237000 * 2) / 3) * (1 - (0.1 / 5) ** 1.5);
  for (const factor of [1, 2]) {
    const { frames, stats } = run(giant, { drive: true }, 170000, 64, factor);
    assert.equal(stats.stop.kind, 'migration endpoint');
    assert.ok(Math.abs(stats.stop.time - predicted) < 0.001);
    assert.ok(Math.abs(frames.at(-1).bodies[1].a - 0.1) < 1e-10);
    for (const f of frames) {
      const a = 5 * (1 - (1.5 * f.time) / 237000) ** (2 / 3);
      assert.ok(Math.abs(f.bodies[1].a - a) < 1e-7);
      assert.ok(Math.abs(f.dE) < 1e-7 && f.dL < 1e-8);
    }
  }
});

test('event comparison uses each run’s own event time and flags incompatible outcomes', () => {
  const s = synthetic(presets.contact);
  const base = run(s).stats;
  const refined = run(s, {}, 0.5, 256, 2).stats;
  const difference = compareEvents(base, refined);
  assert.ok(difference.matched);
  assert.equal(difference.kind, 'contact');
  assert.equal(difference.time, Math.abs(base.stop.time - refined.stop.time));
  assert.ok(difference.time < 1e-10 && difference.distance < 1e-11 && difference.speed < 1e-7);
  assert.deepEqual(compareEvents(base, run(state).stats), { matched: false });
  assert.deepEqual(compareEvents(base, run(s, { stopAU: 0.001 }).stats), { matched: false });
  assert.equal(compareEvents(base, undefined), undefined);
});

test('regular output times introduce no tiny rounding steps on a smooth migration', () => {
  const giant = synthetic(presets.migration);
  const settings = plan(giant, 20000, 64, { solver: 'adaptive', drive: true });
  for (const factor of [1, 2]) {
    const { frames, stats } = simulate({ System, Adaptive }, giant, settings, factor);
    assert.equal(frames.at(-1).time, settings.years);
    assert.equal(stats.steps, settings.steps * factor);
    assert.ok(stats.minStep > (0.999999 * settings.h) / factor);
  }
});
