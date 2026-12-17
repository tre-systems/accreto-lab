// Reconcile native snapshots with the transfer ledger and write a lossless
// browser checkpoint for every seed and resolution. Never pool refinements.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { metrics, verifyCheckpoint, keys, units, differences } from '../web/study.js';
import { profile, validProfile, lineage } from '../web/analysis-data.js';

const [, , root, out = 'web/ensemble'] = process.argv;
if (!root) throw Error('Expected native study directory');
const read = (file) => JSON.parse(readFileSync(file));
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const manifest = read(join(root, 'study.json'));
const records = [];
for (const [path, expected] of Object.entries(manifest.sources)) {
  if (hash(readFileSync(path)) !== expected) throw Error('Solver source differs from study for ' + path);
}
mkdirSync(out, { recursive: true });
for (const { seed, days } of manifest.runs) {
  const id = seed + '-' + days,
    dir = join(root, id),
    checkpoint = join(root, id + '.json');
  execFileSync(process.execPath, ['scripts/scenario.mjs', join(dir, 'disk.json'), checkpoint]);
  const data = verifyCheckpoint(read(checkpoint));
  if (
    data.settings.seed !== seed ||
    data.settings.days !== days ||
    data.snapshot.years !== manifest.years
  )
    throw Error('Incomplete run ' + id);
  data.profiles = [];
  for (let t = 0; t <= manifest.years; t += manifest.profiles) {
    const point = read(join(dir, 'profiles', t + '.json'));
    const sample = data.history.find((x) => x.years === t);
    if (t === 0) data.initialRows = point.rows;
    if (point.years !== t || point.star !== sample.star) throw Error('Wrong sample ' + id + ' at ' + t);
    const census = metrics(point.rows, true, t, point.star);
    const eventCount = 4803 - point.rows.length / 10;
    verifyCheckpoint({
      ...data,
      rows: point.rows,
      profiles: undefined,
      carry: 0,
      events: data.events.slice(0, eventCount * 8),
      history: t === 0 ? [census] : [data.history[0], census],
    });
    if (eventCount * 8 < data.events.length && data.events[eventCount * 8] <= t)
      throw Error('Missing transfer at ' + t);
    if (keys.some((k) => Math.abs(census[k] - sample[k]) > 1e-10))
      throw Error('Profile census differs at ' + t);
    Object.assign(sample, census);
    const p = profile(point.rows, t, point.star, point.budget, point.jumps);
    if (!validProfile(p)) throw Error('Invalid distribution at ' + t);
    data.profiles.push(p);
    if (t === manifest.years && JSON.stringify(point.rows) !== JSON.stringify(data.rows))
      throw Error('Endpoint state mismatch');
  }
  data.source.schedule =
    'Restart boundaries every 100 yr. Distributions, budgets and RMS values every 1,000 yr.';
  const roots = lineage(data.events);
  if (roots.filter((x) => x.id).length !== data.snapshot.cores) throw Error('Invalid merger tree');
  verifyCheckpoint(data);
  const payload = JSON.stringify(data);
  const bytes = gzipSync(payload, { level: 9 });
  writeFileSync(join(out, id + '.json.gz'), bytes);
  const last = data.profiles.at(-1);
  records.push({
    id,
    seed,
    days,
    ...data.snapshot,
    minR: last.minR,
    minQ: last.minQ,
    lowestSampleQ: Math.min(...data.profiles.map((p) => p.minQ)),
    steps: data.steps,
    sha256: hash(bytes),
    jsonSha256: hash(payload),
  });
  console.log(id, data.snapshot.star, data.snapshot.cores, data.snapshot.packets);
}
records.sort((a, b) => b.days - a.days || a.seed - b.seed);
writeFileSync(join(out, 'index.json'), JSON.stringify({ ...manifest, runs: records }, null, 2) + '\n');
const lines = [
  [
    'seed',
    'cap_days',
    'years',
    ...units,
    'star_ME',
    'residual_ME',
    'min_r_AU',
    'min_q_AU',
    'lowest_sample_q_AU',
    'steps',
    ...units.map((k) => 'delta_' + k),
  ],
];
for (const r of records) {
  const diff = differences(r);
  lines.push([
    r.seed,
    r.days,
    r.years,
    ...keys.map((k) => r[k]),
    r.star,
    r.balance,
    r.minR,
    r.minQ,
    r.lowestSampleQ,
    r.steps,
    ...keys.map((k) => diff?.[k]),
  ]);
}
writeFileSync(join(out, 'runs.csv'), lines.map((row) => row.join(',')).join('\n') + '\n');
