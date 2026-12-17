import './runs.mjs';
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { verifyCheckpoint } from '../dist/study.js';
import { disk_state, Solids } from '../dist/lab.js';
const draw = disk_state(2005);
const sample = (i) => Array.from(draw.slice(10 * i, 10 * i + 10));
const embryo = [1, 0, 0.025, 0, 1, 0, 0, 0, Math.PI * 2, 0];
const hit = (c, m) => [2, c, m, c === 2 ? m : 0, 1.0005, 0, 0, -0.6, Math.PI * 2, 0];
const rock = [3, 1, 0.0025, 0, 0.55, 0, 0.004, 0.18, 8.35, 0.2];
const ice = [4, 3, 0.01, 0.01, 1.2, 0, -0.009, 0.2, 5.85, -0.26];
const cases = [];
function run(name, rows, years, days = [8, 4, 2], drag = true, hybridOnly = false, star = 0) {
  const d = new Solids(rows, 0, star, drag, true);
  const start = Array.from(d.rows());
  d.free();
  const methods = hybridOnly ? ['advance_hybrid'] : ['advance', 'advance_hybrid'];
  const series = methods.flatMap((method) =>
    days.map((step) => {
      const s = new Solids(start, 0, star, drag, true);
      while (s[method](years, step, 100) < years) {}
      const data = {
        method,
        step,
        accepted: s.steps(),
        rows: Array.from(s.rows()),
        gain: s.gain(),
        events: Array.from(s.drain()),
      };
      s.free();
      return data;
    }),
  );
  cases.push({ name, years, drag, star, start, series, steps: days.length });
}
if (process.argv[2] === '--checkpoint') {
  // The gas law is stationary. Restart the elapsed-time clock at zero in
  // both models, retaining the measured mass gain of the central star.
  const bytes = readFileSync(process.argv[3]);
  const state = verifyCheckpoint(JSON.parse(bytes[0] === 31 ? gunzipSync(bytes) : bytes));
  run(
    'evolved',
    state.rows,
    8 / 365.25,
    process.argv.includes('--pair') ? [8, 4, 2, 1, 0.5, 0.25, 0.125] : [8, 4, 2, 1, 0.5],
    state.settings.drag,
    true,
    state.history.at(-1).star,
  );
} else {
  run('mixed', [sample(0), sample(1), sample(3402), rock, ice].flat(), 1, [2, 1, 0.5]);
  run('no drag', [sample(0), sample(1), sample(3402), rock, ice].flat(), 1, [2, 1, 0.5], false);
  run('rocks and ice', [rock, ice].flat(), 1, [2, 1, 0.5]);
  run('capture', [embryo, hit(1, 0.0025)].flat(), 0.0012, [8, 2, 0.5]);
  run('coalescence', [embryo, hit(2, 0.1)].flat(), 0.0012, [8, 2, 0.5]);
  run('sink', [1, 1, 0.0025, 0, 0.101, 0, 0, -3, 18, 0], 0.0006, [1, 0.25, 0.125]);
  run('full', draw, 1 / 365.25, [8, 0.5]);
  const pass = [2, 1, 0.0025, 0, 1.0009, 0.0005, 0, -0.65, 2 * Math.PI, 0];
  run('flyby', [...embryo, ...pass], 0.003, [8, 2, 0.125], true, true);
  // A packet orbiting just inside/outside the physical surface exercises
  // multiple close passages within one outer interval.
  const surface = (1e6 + Math.cbrt((3 * 0.025 * 5.9722e27) / (4 * Math.PI * 3))) / 1.495978707e13;
  const gm = (2 * Math.PI) ** 2 * 3.0034896e-6 * 0.0275;
  const apo = 4.5e-5;
  for (const [name, scale] of [
    ['satellite', 1.02],
    ['bound impact', 0.98],
  ]) {
    const a = (apo + scale * surface) / 2;
    const speed = Math.sqrt(gm * (2 / apo - 1 / a));
    const period = 2 * Math.PI * Math.sqrt(a ** 3 / gm);
    const q = [2, 1, 0.0025, 0, 1 + apo, 0, 0, 0, 2 * Math.PI + speed, 0];
    run(name, [...embryo, ...q], 1.4 * period, [8, 2, 0.5], true, true);
  }
  run('outer step', draw, 8 / 365.25, [8, 4, 2, 1, 0.5], true, true);
  if (process.argv.includes('--long')) {
    run('32 days', draw, 32 / 365.25, [8, 4, 2, 1, 0.5], true, true);
    run('one year', draw, 1, [8, 4, 2, 1, 0.5]);
  }
}
console.log(JSON.stringify(cases));
