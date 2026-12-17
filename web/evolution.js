import { save } from './io.js';
import revision from './revision.js';
import { metadata, reference, keys, units, differences, verifyCheckpoint } from './study.js';

const $ = (id) => document.getElementById(id);
const fmt = (n, d = 5) => Number(n.toFixed(d)).toLocaleString('en-GB', { maximumFractionDigits: d });
const showError = (e) => {
  $('warning').hidden = !e;
  $('warning').textContent = e?.message ?? String(e ?? '');
};
let worker, result, checkpoint;
$('revision').textContent = revision.slice(0, 7);
const query = new URLSearchParams(location.search).get('seed');
if (query !== null && /^\d+$/.test(query) && Number(query) <= 4294967295)
  $('seed').value = Number(query);

function options() {
  const direct = $('method').value === 'direct';
  $('direct').hidden = $('target').disabled = !direct;
  $('rates').hidden = direct;
  $('screening').hidden = $('solver').value !== 'hybrid';
  $('run').textContent = checkpoint
    ? 'Continue integration'
    : direct
      ? 'Integrate disk'
      : 'Run comparison';
  $('hint').textContent = checkpoint
    ? 'Resuming at ' + fmt(checkpoint.history.at(-1).years) + ' yr. Choose a later end epoch.'
    : direct
      ? 'Integrates every orbit in double precision. Try one year first. Scenario I requires 100,000 years and a long run.'
      : 'Estimates drift and accretion over 3 Myr. Holds protoplanet orbits fixed. No orbital integration.';
  for (const id of ['method', 'seed', 'days', 'drag', 'accrete', 'solver'])
    $(id).disabled = !!checkpoint;
  $('reset').hidden = !checkpoint;
}
function settings() {
  const seed = $('seed').valueAsNumber;
  if ($('method').value === 'rates')
    return { direct: false, seed, interval: Number($('interval').value), drag: true };
  return {
    direct: true,
    seed,
    solver: $('solver').value,
    search: $('solver').value === 'hybrid' ? $('search').value : 'cpu',
    days: Number($('days').value),
    drag: $('drag').checked,
    accrete: $('accrete').checked,
  };
}
function lock(running) {
  $('controls').disabled = $('scenario').disabled = $('load').disabled = running;
  $('pause').hidden = !running || !result?.settings.direct;
  $('pause').disabled = false;
  $('analyze').hidden = running || !result?.settings.direct;
  $('run').hidden = $('reset').hidden = running;
  $('progress').hidden = !running;
  for (const id of ['saveResults', 'saveState', 'saveEvents']) $(id).disabled = running || !result;
  if (!running) options();
}

function compare() {
  const body = $('results');
  body.replaceChildren();
  const diff = $('differences').checked;
  const row = (cells, empty = false) => {
    const tr = body.insertRow();
    if (empty) tr.classList.add('empty');
    for (const text of cells) tr.insertCell().textContent = text;
  };
  for (const ref of reference) {
    const observed = result?.history?.find((x) => x.years === ref.years);
    const data = observed && (diff ? differences(observed) : observed);
    row([ref.scenario, fmt(ref.years / 1e6), 'Paper', ...keys.map((k) => fmt(ref[k]))]);
    row(
      [
        '',
        '',
        diff ? 'Δ' : result?.settings.direct ? 'Direct' : 'Statistical',
        ...keys.map((k) => (data ? (diff && data[k] > 1e-8 ? '+' : '') + fmt(data[k], 4) : '—')),
      ],
      !data,
    );
  }
  $('qualification').textContent = result?.settings.direct
    ? 'Only integrated states at the exact published ages appear here. A single seed cannot establish agreement for the population.'
    : 'These estimates use fixed protoplanet orbits. The protoplanet count stays at 75 by construction. Scattering and embryo mergers can change every column.';
}

function plot() {
  const canvas = $('plot'),
    w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (!w || !h) return;
  const ctx = canvas.getContext('2d'),
    ratio = devicePixelRatio || 1;
  canvas.width = w * ratio;
  canvas.height = h * ratio;
  ctx.scale(ratio, ratio);
  const points = [];
  const orbital = result?.settings.direct;
  const title = orbital ? 'Osculating eccentricity' : 'Protoplanet mass (M⊕)';
  canvas.setAttribute(
    'aria-label',
    orbital
      ? 'Eccentricity against semi-major axis for all bound solids. Larger markers show protoplanets.'
      : 'Protoplanet mass against semi-major axis.',
  );
  if (result?.rows) {
    const {
      rows,
      settings: { direct },
      snapshot,
    } = result;
    for (let i = 0; i < rows.length; i += direct ? 10 : 5) {
      if (!direct && rows[i + 1] % 2) continue;
      let a = rows[i + 4],
        m = rows[i + 2];
      if (direct) {
        const r = Math.hypot(...rows.slice(i + 4, i + 7)),
          v = Math.hypot(...rows.slice(i + 7, i + 10));
        const mu = 4 * Math.PI ** 2 * (1 + 3.0034896e-6 * (snapshot.star + rows[i + 2]));
        a = 1 / (2 / r - (v * v) / mu);
        const dot = rows[i + 4] * rows[i + 7] + rows[i + 5] * rows[i + 8] + rows[i + 6] * rows[i + 9];
        m = Math.hypot(1 - r / a, dot / Math.sqrt(mu * a));
      }
      if (a > 0 && Number.isFinite(a))
        points.push({ a, m, ice: rows[i + 1] >= 2, packet: rows[i + 1] % 2 });
    }
  }
  const scale = orbital ? 100 : 20;
  const upper = Math.max(
    orbital ? 0.03 : 0.15,
    Math.ceil(1.1 * scale * Math.max(0, ...points.map((p) => p.m))) / scale,
  );
  const right = Math.max(4, ...points.map((p) => p.a));
  const x = (a) => 54 + ((w - 75) * a) / right,
    y = (m) => h - 39 - ((h - 70) * m) / upper;
  ctx.font = '11px system-ui';
  ctx.fillStyle = '#afbed0';
  ctx.fillText(title, 10, 16);
  for (let i = 0; i <= 4; i++) {
    ctx.textAlign = 'right';
    ctx.fillStyle = '#a4b9d2';
    ctx.fillText(fmt((upper * i) / 4, 3), 46, y((upper * i) / 4) + 3);
    ctx.fillStyle = '#22354a';
    ctx.fillRect(x(0), y((upper * i) / 4), w - 75, 1);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#a4b9d2';
    ctx.fillText(fmt((right * i) / 4, 2), x((right * i) / 4), h - 23);
  }
  ctx.fillText('Semi-major axis (AU)', w / 2, h - 6);
  ctx.strokeStyle = '#8496a8';
  for (const p of points.reverse()) {
    const color = p.ice ? '#7ce2fd' : '#ffbc80';
    if (!result.settings.direct) {
      const start = p.ice ? 0.1 : 0.025;
      ctx.fillStyle = color + '55';
      ctx.fillRect(x(p.a), y(p.m), 1, y(start) - y(p.m));
      ctx.beginPath();
      ctx.arc(x(p.a), y(start), 2.5, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = p.packet ? color + '78' : color;
    ctx.beginPath();
    ctx.arc(x(p.a), y(p.m), p.packet ? 1.2 : 3.3, 0, Math.PI * 2);
    ctx.fill();
    if (orbital && !p.packet) {
      ctx.strokeStyle = '#0b1b28';
      ctx.stroke();
    }
  }
}
function render() {
  compare();
  plot();
  if (!result) return;
  const { snapshot: s, settings: cfg, events, rate, steps } = result;
  const { direct, seed, days, drag, accrete, interval } = cfg;
  $('chartTitle').textContent = direct ? 'Direct N-body' : 'Statistical growth';
  document.querySelector('.key span:last-child').textContent = direct
    ? 'Large marks · protoplanets. Bound orbits only.'
    : '○ Initial mass';
  $('context').textContent =
    'Seed ' +
    seed +
    ' · ' +
    (direct
      ? fmt(s.years, 7) +
        ' orbital yr integrated · ' +
        days +
        ' d cap · drag ' +
        (drag ? 'on' : 'off') +
        ' · mergers ' +
        (accrete ? 'on' : 'off')
      : fmt(s.years / 1e6, 4) +
        ' Myr model age · ' +
        interval +
        ' yr updates · fixed annuli, no orbits integrated');
  $('summary').replaceChildren();
  for (const [label, value] of [
    ['Solids', fmt(s.solid, 4) + ' M⊕'],
    ['Largest', fmt(s.largest, 4) + ' M⊕'],
    ['Protoplanet fraction', fmt(s.fraction, 4)],
    ['Star gained', fmt(s.star, 4) + ' M⊕'],
  ]) {
    const div = document.createElement('div'),
      b = document.createElement('b');
    div.textContent = label;
    b.textContent = value;
    div.append(b);
    $('summary').append(div);
  }
  $('ledger').textContent =
    fmt(s.cores) +
    ' protoplanets · ' +
    fmt(s.packets) +
    ' super-planetesimals · ' +
    fmt(events.length / (direct ? 8 : 5)) +
    ' transfers · mass residual ' +
    s.balance.toExponential(1) +
    ' M⊕ · ' +
    fmt(steps) +
    (cfg.solver === 'hybrid' ? ' steps excluding local substeps' : ' steps') +
    (direct && rate > 0 ? ' · ' + fmt(rate, 3) + ' yr/s' : '');
  if (direct)
    $('ledger').textContent +=
      ' · RMS e (protoplanets / packets) ' + fmt(s.coreE, 7) + ' / ' + fmt(s.packetE, 7);
  const engine = result.search;
  $('compute').hidden = !direct;
  $('compute').textContent =
    cfg.solver === 'hybrid'
      ? 'Hybrid · f64 dynamics · ' +
        (engine ? engine.backend + ' encounter search' : 'local encounters') +
        (engine?.reason ? ' · ' + engine.reason : '') +
        (engine?.gpuMs != null
          ? ' · search timing ' + fmt(engine.cpuMs, 3) + ' ms CPU / ' + fmt(engine.gpuMs, 3) + ' ms GPU'
          : '') +
        (engine?.gpuSteps ? ' · ' + fmt(engine.gpuSteps) + ' GPU steps' : '')
      : 'Shared adaptive steps · f64 dynamics';
  if (result.source?.runtime === 'native Rust f64')
    $('compute').textContent =
      'Native Rust · f64 · hybrid · CPU encounter search. Continuing uses browser WebAssembly. Trajectories can diverge between builds.';
  $('analyze').hidden = !!worker || !direct;
  $('saveState').textContent = direct ? 'Checkpoint · JSON' : 'Results · JSON';
  $('saveEvents').disabled = !!worker || !events.length;
}

function resume(record) {
  checkpoint = record;
  $('method').value = 'direct';
  const { seed, days, drag, accrete } = record.settings;
  $('solver').value = record.settings.solver ?? 'shared';
  $('search').value = record.settings.search ?? 'auto';
  $('seed').value = seed;
  $('days').value = days;
  $('drag').checked = drag;
  $('accrete').checked = accrete;
  if ($('target').valueAsNumber <= record.snapshot.years)
    $('target').value = Math.min(3e6, Math.ceil(record.snapshot.years) + 1);
  options();
}
function finish(message) {
  worker?.terminate();
  worker = null;
  $('status').textContent = message;
  lock(false);
}
function run() {
  if (worker) return;
  const cfg = settings(),
    target = cfg.direct ? $('target').valueAsNumber : 3000000;
  if (checkpoint && target <= checkpoint.snapshot.years)
    return showError('The end epoch must be later than the checkpoint.');
  showError();
  const parent = checkpoint;
  const base = {
    ...metadata(cfg, revision, target),
    previousRevision: parent?.revision,
    initialSource: parent?.source ?? parent?.initialSource,
  };
  result = { ...base, history: [] };
  $('compute').hidden = true;
  $('progress').value = 0;
  $('status').textContent = 'Starting…';
  lock(true);
  worker = new Worker(new URL('./study-worker.js', import.meta.url), { type: 'module' });
  function failure(error) {
    const last = result?.settings.direct && result?.snapshot ? result : parent;
    result = last;
    if (last) {
      if (last.history.at(-1)?.years !== last.snapshot.years) last.history.push(last.snapshot);
      resume(last);
      finish('Stopped');
      render();
      showError(String(error) + ' The last complete sample is available for export.');
    } else {
      clear();
      showError(error);
    }
  }
  worker.onerror = (e) => failure(e.message);
  worker.onmessage = ({ data }) => {
    if (data.error) return failure(data.error);
    result = { ...base, ...data, rows: Array.from(data.rows) };
    $('progress').value = result.snapshot.years / target;
    $('status').textContent = 'Running · ' + fmt(100 * $('progress').value, 1) + '%';
    if (data.done) {
      finish(data.paused ? 'Paused' : 'Complete');
      if (cfg.direct && data.snapshot.years < 3e6) resume(result);
      else if (cfg.direct) {
        checkpoint = null;
        options();
      }
    }
    render();
  };
  worker.postMessage({ settings: cfg, target, checkpoint: parent });
}
function clear() {
  result = checkpoint = null;
  $('compute').hidden = true;
  for (const id of ['summary', 'context', 'ledger']) $(id).replaceChildren();
  $('chartTitle').textContent = 'Growth across the disk';
  finish('Ready');
  compare();
  plot();
}
$('solver').onchange = options;
$('method').onchange = () => {
  showError();
  clear();
};
$('configure').onsubmit = (e) => {
  e.preventDefault();
  run();
};
$('differences').onchange = compare;
$('pause').onclick = () => {
  worker?.postMessage({ stop: true });
  $('pause').disabled = true;
};
$('reset').onclick = () => {
  showError();
  clear();
};
function loadState(data, status) {
  data.snapshot = data.history.at(-1);
  result = data;
  resume(data);
  finish(status);
  render();
}

async function loadScenario() {
  showError();
  lock(true);
  $('pause').hidden = true;
  $('status').textContent = 'Loading disk…';
  try {
    const response = await fetch('./scenario-i.json');
    if (!response.ok) throw Error('Unable to load the saved Scenario I disk.');
    const data = verifyCheckpoint(await response.json());
    if (
      data.history.at(-1).years !== reference[0].years ||
      data.settings.solver !== 'hybrid' ||
      data.settings.seed !== 2005
    )
      throw Error('Unexpected Scenario I checkpoint.');
    loadState(data, 'Scenario I loaded');
  } catch (e) {
    finish('Load failed');
    showError(e);
  }
}
$('scenario').onclick = loadScenario;
$('analyze').onclick = () => {
  try {
    sessionStorage.setItem('disk-transfer', JSON.stringify(result));
    location.href = './analysis.html?view=growth&run=current';
  } catch {
    showError('Save a JSON checkpoint and open it in Disk analysis. Browser storage is full.');
  }
};
$('load').onclick = () => $('file').click();
$('file').onchange = async () => {
  try {
    const file = $('file').files[0];
    if (!file) return;
    if (file.size > 12 * 1024 ** 2) throw Error('Select a disk checkpoint under 12 MiB.');
    const data = verifyCheckpoint(JSON.parse(await file.text()));
    loadState(data, 'Checkpoint loaded');
    showError(
      data.revision === revision
        ? ''
        : 'This checkpoint comes from a different build. Results may differ.',
    );
  } catch (e) {
    showError(e);
  } finally {
    $('file').value = '';
  }
};
$('saveResults').onclick = () => {
  const { settings: c, history } = result;
  const lines = [
    [
      'revision',
      'model',
      'seed',
      'drag',
      'mergers',
      'solver',
      'max_days',
      'interval_yr',
      'years',
      ...units,
      'star_ME',
      'balance_ME',
      'core_rms_e',
      'packet_rms_e',
      'scenario',
      ...units.map((k) => 'paper_' + k),
      ...units.map((k) => 'delta_' + k),
    ],
  ];
  for (const s of history) {
    const target = reference.find((r) => r.years === s.years);
    const delta = differences(s);
    lines.push([
      result.revision,
      c.direct ? 'direct' : 'statistical',
      c.seed,
      c.drag,
      c.direct ? c.accrete : 'packet capture',
      c.direct ? (c.solver ?? 'shared') : '',
      c.direct ? c.days : '',
      c.direct ? '' : c.interval,
      s.years,
      ...keys.map((k) => s[k]),
      s.star,
      s.balance,
      s.coreE,
      s.packetE,
      target?.scenario,
      ...keys.map((k) => target?.[k]),
      ...keys.map((k) => delta?.[k]),
    ]);
  }
  save(
    'table2.csv',
    lines.map((r) => r.join(',') + '\n'),
    'text/csv',
  );
};
$('saveState').onclick = () =>
  save(
    'disk-' + (result.settings.direct ? 'checkpoint' : 'results') + '.json',
    JSON.stringify(result),
    'application/json',
  );
$('saveEvents').onclick = () => {
  const { eventColumns, events } = result;
  const data = [['revision', 'seed', 'model', ...eventColumns].join(',') + '\n'];
  for (let i = 0; i < events.length; i += eventColumns.length)
    data.push(
      [
        result.revision,
        result.settings.seed,
        result.settings.direct ? 'direct' : 'statistical',
        ...events.slice(i, i + eventColumns.length),
      ].join(',') + '\n',
    );
  save('disk-transfers.csv', data, 'text/csv');
};
new ResizeObserver(plot).observe($('plot'));
options();
compare();
if (new URLSearchParams(location.search).get('scenario') === 'I') loadScenario();
else if (new URLSearchParams(location.search).get('run') === 'current') {
  try {
    loadState(
      verifyCheckpoint(JSON.parse(sessionStorage.getItem('disk-transfer'))),
      'Checkpoint loaded',
    );
  } catch {
    showError('Open a saved disk checkpoint to continue.');
  }
} else run();
