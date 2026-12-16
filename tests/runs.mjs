import { readFileSync } from 'node:fs';
import { System, initSync } from '../dist/lab.js';
import { presets, fromAccreto, plan, integrate, synthetic } from '../dist/model.js';

initSync({ module: readFileSync('dist/lab_bg.wasm') });
export { System };
export const imported = fromAccreto(JSON.parse(readFileSync('dist/cutoff.json')));

if (import.meta.main) {
  const result = [synthetic(presets.warm), imported].map((state) => {
    const settings = plan(state, state === imported ? 2 : 24, 256);
    const samples = [1, 2].map((factor) => {
      const frames = integrate(System, state, settings, factor);
      return frames
        .filter((f, i) => i % 100 === 0 || i === frames.length - 1)
        .map((f) => ({ t: f.time, rows: f.bodies.map((b) => b.row) }));
    });
    return { state, settings, samples };
  });
  console.log(JSON.stringify(result));
}
