// Convert a native restart into a browser checkpoint. Reconcile the whole
// sampled history with the event ledger before computing any Table 2 deltas.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import {
  metadata,
  metrics,
  differences,
  keys,
  units,
  reference,
  verifyCheckpoint,
} from '../web/study.js';

const [, , input, output] = process.argv;
if (!input) throw Error('Usage: node scripts/scenario.mjs RUN/disk.json [checkpoint.json]');
const bytes = readFileSync(input);
const { format, rows, history, events, settings, steps, carry, star, years } = JSON.parse(bytes);
if (
  format !== 'accreto-lab/native-v1' ||
  settings.solver !== 'hybrid' ||
  history.at(-1).years !== years ||
  history.at(-1).star !== star ||
  steps < 1
)
  throw Error('Expected a native hybrid run.');
const snapshot = metrics(rows, true, years, star);
for (const key of keys)
  if (Math.abs(snapshot[key] - history.at(-1)[key]) > 1e-9)
    throw Error('Terminal census differs from the Cartesian state.');
history[history.length - 1] = snapshot;
const record = verifyCheckpoint({
  ...metadata(settings, 'local', years),
  source: {
    runtime: 'native Rust f64',
    checkpointSha256: createHash('sha256').update(bytes).digest('hex'),
    schedule: 'Integrate to each epoch in history. RMS eccentricities are available at the final epoch.',
  },
  rows,
  events,
  history,
  steps,
  carry,
  snapshot,
  done: true,
  paused: false,
});

// The first two rocky/icy class IDs are assigned by Table 1 zone order.
const core = (id) => id <= 66 || (id > 3402 && id <= 3411);
const masses = new Map();
for (let id = 1; id <= 4803; id++) if (core(id)) masses.set(id, id <= 66 ? 0.025 : 0.1);
let absorbed = 0,
  k = 0,
  packets = 4728;
for (const point of history) {
  while (k < events.length && events[k] <= point.years) {
    const [, receiver, donor, mass] = events.slice(k, k + 4);
    if (!receiver) absorbed += mass;
    else masses.set(receiver, masses.get(receiver) + mass);
    if (core(donor)) masses.delete(donor);
    else packets--;
    k += 8;
  }
  const total = 24.81 - absorbed;
  const embryos = [...masses.values()];
  const fraction = total > 1e-10 ? embryos.reduce((a, b) => a + b, 0) / total : 0;
  if (
    point.packets !== packets ||
    point.cores !== masses.size ||
    Math.abs(point.star - absorbed) > 1e-9 ||
    Math.abs(point.solid - total) > 1e-9 ||
    Math.abs(point.largest - Math.max(0, ...embryos)) > 1e-9 ||
    Math.abs(point.fraction - fraction) > 1e-9
  )
    throw Error('Ledger mismatch at year ' + point.years);
}
if (output) writeFileSync(output, JSON.stringify(record) + '\n');
console.log(
  [
    'years',
    'scenario',
    ...units,
    ...units.map((k) => 'paper_' + k),
    ...units.map((k) => 'delta_' + k),
  ].join(','),
);
for (const point of history) {
  const paper = reference.find((x) => x.years === point.years);
  const delta = differences(point);
  if (!paper && point !== snapshot) continue;
  console.log(
    [point.years, paper?.scenario, ...[point, paper, delta].flatMap((r) => keys.map((k) => r?.[k]))]
      .map((x) => (typeof x === 'number' ? Number(x.toPrecision(12)) : x))
      .join(','),
  );
}
