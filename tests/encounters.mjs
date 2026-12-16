import { System } from './runs.mjs';
import { Adaptive } from '../dist/lab.js';
import { presets, synthetic, plan, simulate } from '../dist/model.js';

const inclined = structuredClone(presets.flyby);
inclined.name = 'Inclined';
inclined.planets[1][4] = 0.35;
const peri = { name: 'High e', star: 1, planets: [['Body', 1, 1, 0.98, 37, 60, 20, 180]] };
const retrograde = {
  name: 'Retrograde',
  star: 1,
  planets: [
    ['Body', 1, 1, 0, 0, 0, 0, 0],
    ['Visitor', 2, 1.001, 0, 180, 0, 0, -26],
  ],
};
const cases = [
  [presets.flyby, 0.5],
  [presets.contact, 0.5],
  [inclined, 0.35],
  [peri, 0.8],
  [retrograde, 0.1],
  [presets.flyby, 0.2, 0.00013939],
  [presets.flyby, 0.2, 0.00013938],
];
console.log(
  JSON.stringify(
    cases.map(([input, years, stopAU = 0]) => {
      const state = synthetic(input);
      const settings = plan(state, years, 128, { solver: 'adaptive', stopAU });
      const results = [1, 2].map((factor) => {
        const result = simulate({ System, Adaptive }, state, settings, factor);
        return {
          stats: result.stats,
          samples: result.frames.map((f) => ({ time: f.time, rows: f.bodies.map((b) => b.row) })),
        };
      });
      return { state, settings, results };
    }),
  ),
);
