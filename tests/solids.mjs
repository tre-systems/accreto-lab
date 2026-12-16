import './runs.mjs';
import { disk_state, Solids } from '../dist/lab.js';
const draw = disk_state(2005);
const sample = (i) => Array.from(draw.slice(10 * i, 10 * i + 10));
const embryo = [1, 0, 0.025, 0, 1, 0, 0, 0, Math.PI * 2, 0];
const hit = (c, m) => [2, c, m, c === 2 ? m : 0, 1.0005, 0, 0, -0.6, Math.PI * 2, 0];
const rock = [3, 1, 0.0025, 0, 0.55, 0, 0.004, 0.18, 8.35, 0.2];
const ice = [4, 3, 0.01, 0.01, 1.2, 0, -0.009, 0.2, 5.85, -0.26];
const cases = [];
function run(name, rows, years, days = [8, 4, 2], drag = true) {
  const d = new Solids(rows, 0, 0, drag, true);
  const start = Array.from(d.rows());
  d.free();
  const series = days.map((step) => {
    const s = new Solids(start, 0, 0, drag, true);
    while (s.advance(years, step, 100) < years) {}
    const data = { step, rows: Array.from(s.rows()), gain: s.gain(), events: Array.from(s.drain()) };
    s.free();
    return data;
  });
  cases.push({ name, years, drag, start, series });
}
run('mixed', [sample(0), sample(1), sample(3402), rock, ice].flat(), 1, [2, 1, 0.5]);
run('no drag', [sample(0), sample(1), sample(3402), rock, ice].flat(), 1, [2, 1, 0.5], false);
run('rocks and ice', [rock, ice].flat(), 1, [2, 1, 0.5]);
run('capture', [embryo, hit(1, 0.0025)].flat(), 0.0012, [8, 2, 0.5]);
run('coalescence', [embryo, hit(2, 0.1)].flat(), 0.0012, [8, 2, 0.5]);
run('sink', [1, 1, 0.0025, 0, 0.101, 0, 0, -3, 18, 0], 0.0006, [1, 0.25, 0.125]);
run('full', draw, 1 / 365.25, [8, 0.5]);
console.log(JSON.stringify(cases));
