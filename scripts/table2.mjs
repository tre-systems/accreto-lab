// Recreate the statistical comparison using the same release WASM as the page.
import { readFileSync } from 'node:fs';
import { initSync, Growth } from '../dist/lab.js';
import { reference, metrics, differences, keys, units } from '../dist/study.js';
initSync({ module: readFileSync('dist/lab_bg.wasm') });
console.log(
  [
    'method',
    'seed',
    'interval_yr',
    'scenario',
    'age_yr',
    ...units,
    'stellar_gain_ME',
    'mass_residual_ME',
    ...units.map((u) => 'paper_' + u),
    ...units.map((u) => 'delta_' + u),
  ].join(','),
);
for (let seed = 2005; seed <= 2012; seed++) {
  for (const interval of [500, 250]) {
    const disk = new Growth(seed);
    for (const ref of reference) {
      disk.advance(ref.years, interval);
      const lab = metrics(disk.rows(), false, ref.years, disk.gain());
      const delta = differences(lab);
      console.log(
        [
          'statistical',
          seed,
          interval,
          ref.scenario,
          ref.years,
          ...keys.map((k) => lab[k]),
          lab.star,
          lab.balance,
          ...keys.map((k) => ref[k]),
          ...keys.map((k) => delta[k]),
        ]
          .map((x) => (typeof x === 'number' ? Number(x.toPrecision(12)) : x))
          .join(','),
      );
    }
    disk.free();
  }
}
