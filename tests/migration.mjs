import { System } from './runs.mjs';
import { Adaptive } from '../dist/lab.js';
import { presets, synthetic, plan, simulate } from '../dist/model.js';

const results = [
  presets.migration,
  {
    name: 'Tilted giant and embryo',
    star: 1,
    planets: [
      ['Giant', 159, 5, 0.04, 2, 60, 10, 40],
      ['Embryo', 0.1, 3.4, 0.02, 1, 0, 100, 20],
    ],
  },
].map((input) => {
  const state = synthetic(input);
  const settings = plan(state, 1000, 64, { solver: 'adaptive', drive: true });
  const { frames } = simulate({ System, Adaptive }, state, settings);
  return {
    state,
    samples: frames
      .filter((_, i) => i % 100 === 0 || i === frames.length - 1)
      .map((f) => ({
        t: f.time,
        rows: f.bodies.map((b) => b.row),
        a: f.bodies[1].a,
        work: f.work,
        impulse: f.impulse,
      })),
  };
});
console.log(JSON.stringify(results));
