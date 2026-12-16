import { presets, synthetic, fromAccreto, plan, maxOffset, compareEvents, EARTH } from './model.js';
import { previewDisk } from './disk.js';
import { describe, experimentPlan, options, restore } from './report.js';
import { drawOrbits, plot, color, drawPassage, separation } from './plots.js';
import { createField } from './field.js';
import { saveGrid, saveSeries, saveState, readFile } from './io.js';
import revision from './revision.js';

const $ = (id) => document.getElementById(id);
const icons = {
  book: 'M12 6Q7 3 2 5V19Q7 17 12 20Q17 17 22 19V5Q17 3 12 6V20',
  up: 'M4 15V20H20V15M12 15V3M6 9L12 3L18 9',
  down: 'M4 15V20H20V15M12 3V15M6 9L12 15L18 9',
  settings: 'M3 6H7M11 6H21M3 12H14M18 12H21M3 18H7M11 18H21M7 4V8H11V4ZM14 10V14H18V10ZM7 16V20H11V16Z',
  orbit:
    'M21 12A9 9 0 1 1 3 12A9 9 0 1 1 21 12M2 19C-2 14 17 1 22 5C26 10 7 23 2 19M13 12A1 1 0 1 1 11 12A1 1 0 1 1 13 12',
  chart: 'M3 3V21H21M6 15L11 9L15 13L21 5',
  fit: 'M3 9V3H9M15 3H21V9M21 15V21H15M9 21H3V15',
  play: 'M6 4L19 12L6 20Z',
  run: 'M6 4L19 12L6 20Z',
  pause: 'M6 5H10V19H6ZM14 5H18V19H14Z',
  rewind: 'M5 5V19M19 5L8 12L19 19Z',
  edit: 'M4 16L16 4L20 8L8 20L3 21ZM13 7L17 11',
  star: 'M17 12A5 5 0 1 1 7 12A5 5 0 1 1 17 12M12 2V4M12 20V22M2 12H4M20 12H22M5 5L6 6M18 18L19 19M5 19L6 18M18 6L19 5',
};
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', icons[name]);
  path.setAttribute('fill', ['play', 'run', 'pause'].includes(name) ? 'currentColor' : 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.7');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}
document.querySelectorAll('[data-icon]').forEach((el) => el.replaceWith(icon(el.dataset.icon)));
$('revision').textContent = revision.slice(0, 7);
const num = (x) => Number(x.toPrecision(5)).toString();
const exp = (x) => x.toExponential(2).replace('e-', 'e−');
const unit = (value) => Number(value.toPrecision(4)).toString();
const active = () => current.frames[frameIndex];
let passage = null;
let current,
  frameIndex = 0,
  selected = 1,
  radius = 1,
  geometry,
  fieldResult;
let elements = presets.warm,
  setup = synthetic(elements),
  workers = [],
  playing = false,
  statusText = '';
const fieldReady = createField();
const transforms = {};
function warn(message = '') {
  $('notice').textContent = message;
  $('notice').hidden = !message;
}
function status(message, busy = false) {
  $('status').classList.toggle('busy', busy);
  $('status').textContent = message;
}
function lock(busy) {
  $('config').disabled = busy;
  for (const id of ['play', 'scrub', 'rewind', 'quantity', 'planet', 'field', 'inspect', 'return'])
    $(id).disabled = busy || !current;
  $('cancel').hidden = !busy;
  $('run').hidden = busy;
  $('import').disabled = busy;
  $('export').disabled = busy || !current;
}
function stopWorkers() {
  workers.forEach((worker) => worker.terminate());
  workers = [];
  lock(false);
}
function task(state, settings, factor) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    workers.push(worker);
    worker.onmessage = ({ data }) => {
      if (data.error) reject(new Error(data.error));
      else if (data.frames) resolve(data);
      else if (factor === 1) status('Integrating · ' + Math.floor(100 * data.progress) + '%', true);
    };
    worker.onerror = (e) => reject(new Error(e.message || 'Could not load the integration worker.'));
    worker.postMessage({ state, settings, factor });
  });
}
function populate(state, initial) {
  setup = state;
  elements = initial;
  $('preset').value = activePreset();
  $('host').replaceChildren(icon('star'), 'Host · ' + num(state.rows[0][0]) + ' M☉');
  $('bodies').replaceChildren();
  const s = state.source;
  $('migrationOptions').dataset.available =
    s.elements?.reference || s.elements?.typeIIControl || $('drive').checked ? 'yes' : 'no';
  $('forceName').textContent = 'Type II force on ' + state.names[1];
  $('provenance').hidden = s.kind !== 'accreto' && state.epoch === 0;
  $('provenance').textContent =
    (s.kind === 'accreto'
      ? 'Seed ' +
        s.seed +
        ' · ' +
        s.profile +
        '. Accelerated disk age ' +
        num(s.age_myr) +
        ' Myr, only ' +
        num(s.orbital_years) +
        ' orbital yr integrated. Cut ≥ 0.12 M⊕ removes ' +
        s.omitted +
        ' bodies (' +
        num(s.omittedME) +
        ' M⊕) and their gravity. '
      : '') + (state.epoch ? 'Restart from Lab year ' + num(state.epoch) + '.' : '');
  $('edit').hidden = !initial;
  if (state.radii?.some((x) => x > 0)) $('host').append(' · R ' + num(state.radii[0]) + ' AU');
}
function table(state, frame) {
  $('bodies').replaceChildren();
  frame.bodies.slice(1).forEach((b, j) => {
    const row = $('bodies').insertRow();
    const cell = row.insertCell();
    const marker = document.createElement('span');
    marker.className = 'dot';
    marker.style.background = color(j + 1);
    cell.append(marker, state.names[j + 1]);
    cell.title = state.names[j + 1] + ' · radius ' + (state.radii?.[j + 1] ?? 0) + ' AU';
    const values = elements
      ? elements.planets[j].slice(1, 4)
      : [b.row[0] / (state.source.earth_solar ?? EARTH), b.a, b.e];
    for (const n of values) {
      const td = row.insertCell();
      td.textContent = Number(n.toPrecision(5)).toString();
      td.title = String(n);
    }
  });
}
function resetControls() {
  $('preset').value = activePreset();
  if (current) restore(current.settings, Boolean(current.fine));
}
function configure(state) {
  return plan(state, $('years').valueAsNumber, $('resolution').valueAsNumber, experimentPlan());
}
async function run(state = setup, initial = elements) {
  pause();
  warn();
  const started = performance.now();
  try {
    const settings = configure(state);
    lock(true);
    status('Integrating…', true);
    const [base, comparison] = await Promise.all([
      task(state, settings, 1),
      $('refine').checked ? task(state, settings, 2) : null,
    ]);
    const { frames, stats } = base,
      fine = comparison?.frames,
      refined = comparison?.stats;
    const end = frames.at(-1);
    const summary = {
      integratedYears: end.time,
      eventDifference: compareEvents(stats, refined),
      base: stats,
      refined,
      energy: Math.max(...frames.map((f) => Math.abs(f.dE))),
      angular: Math.max(...frames.map((f) => f.dL)),
      position: fine ? maxOffset(frames, fine) : null,
    };
    current = { state, settings, frames, fine, summary, stats, refined };
    passage = null;
    $('pending').hidden = true;
    populate(state, initial);
    selected = 1;
    frameIndex = frames.length - 1;
    describe(current);
    options();
    table(state, frames[0]);
    fit();
    statusText =
      (stats.stop ? 'Stopped' : 'Completed') +
      ' · ' +
      Number(end.time.toPrecision(8)) +
      ' yr integrated · ' +
      Math.round(performance.now() - started) +
      ' ms';
    status(statusText);
    if (summary.eventDifference?.matched === false)
      warn(
        'The two resolutions disagree on the event or pair. Increase the resolution before interpreting the outcome.',
      );
    else if (summary.energy > 1e-4)
      warn('Large energy residual. Increase the steps per orbit and check agreement.');
    else if (frames.some((f) => f.bodies.some((b) => b.e >= 1)))
      warn('An osculating orbit reaches e ≥ 1. Unbound paths have no ellipse on the map.');
  } catch (error) {
    resetControls();
    status(current ? 'Previous result displayed' : 'Run stopped');
    warn(
      'Run stopped. ' +
        (error.message ?? error) +
        (String(error).includes('Unresolved') ? ' Select Bulirsch–Stoer for encounters.' : ''),
    );
  } finally {
    stopWorkers();
  }
}
function activePreset() {
  return (
    Object.keys(presets).find((k) => presets[k] === elements) ??
    (setup?.source.kind === 'accreto' && !setup.epoch && setup.name === 'Accreto 183000265'
      ? 'accreto'
      : 'custom')
  );
}
$('experiment').onsubmit = (e) => {
  e.preventDefault();
  run();
};
$('cancel').onclick = () => {
  stopWorkers();
  resetControls();
  status(current ? statusText : 'Cancelled');
};
$('config').oninput = () => {
  $('pending').hidden = false;
};
$('solver').onchange = () => {
  if ($('solver').value === 'fixed') $('drive').checked = false;
  options();
};
$('drive').onchange = options;
$('fullPath').onclick = () => {
  $('years').value = 170000;
  $('resolution').value = 64;
  run();
};
$('preset').onchange = async (e) => {
  const key = e.target.value;
  const drive = ['migration', 'embryo'].includes(key);
  const adaptive = drive || ['flyby', 'contact'].includes(key);
  restore(
    {
      years: drive ? (key === 'migration' ? 20000 : 1000) : adaptive ? 0.5 : key === 'accreto' ? 2 : 24,
      solver: adaptive ? 'adaptive' : 'fixed',
      resolution: drive ? 64 : 256,
      drive,
    },
    true,
  );
  try {
    if (key === 'accreto') {
      $('config').disabled = true;
      const state = fromAccreto(await (await fetch('./cutoff.json')).json());

      run(state, null);
    } else if (presets[key]) {
      run(synthetic(presets[key]), presets[key]);
    }
  } catch (error) {
    lock(false);
    resetControls();
    warn(error.message);
  }
};
function fit() {
  if (!current) return;
  radius = passage
    ? passage.distance * 2.5
    : Math.max(...current.frames[0].bodies.slice(1).map((b) => b.a * (1 + b.e))) * 1.03;
  draw();
}
function zoom(multiplier) {
  if (!current) return;
  radius = Math.min(1e9, Math.max(1e-9, radius * multiplier));
  draw();
}
$('zoomIn').onclick = () => zoom(0.7);
$('zoomOut').onclick = () => zoom(1 / 0.7);
$('fit').onclick = fit;
let pending,
  computing = false;
function updateField() {
  fieldResult = null;
  $('saveField').disabled = true;
  $('heat').hidden = $('scale').hidden = $('engine').hidden = !!passage || !$('field').checked;
  pending = !passage && $('field').checked ? { ...geometry, frame: active() } : null;
  if (!computing && pending) renderField();
}
async function renderField() {
  computing = true;
  try {
    const compute = await fieldReady;
    while (pending) {
      const { frame, w, h, scale } = pending;
      pending = null;
      const result = await compute(frame.bodies, w, h, scale);
      if (
        passage ||
        frame !== active() ||
        scale !== geometry.scale ||
        w !== geometry.w ||
        h !== geometry.h ||
        !$('field').checked
      )
        continue;
      fieldResult = result;
      $('saveField').disabled = false;
      const canvas = $('heat');
      canvas.width = result.w;
      canvas.height = result.h;
      canvas.style.height = result.h * result.au * scale + 'px';
      canvas.style.top = (h - result.h * result.au * scale) / 2 + 'px';
      canvas.getContext('2d').putImageData(result.image, 0, 0);
      $('engine').textContent = result.backend;
    }
  } catch (error) {
    $('field').checked = false;
    updateField();
    warn('Field unavailable. ' + error.message);
  } finally {
    computing = false;
  }
}
function draw() {
  if (!current) return;
  const { state, frames, fine, settings } = current,
    frame = active();
  $('scrub').value = frameIndex;
  const fmt = (t) => Number(t.toPrecision(8));
  $('clock').textContent = fmt(frame.time) + ' / ' + fmt(frames.at(-1).time) + ' yr';
  $('clock').title = 'Elapsed ' + frame.time + ' yr · step ' + frame.step;
  const b = frame.bodies[selected],
    key = $('quantity').value;
  for (const [id, value] of [
    ['axis', b.a],
    ['ecc', b.e],
    ['inc', b.i],
  ])
    $(id).textContent = unit(value);
  $('fieldLabel').hidden = !!passage;
  $('return').hidden = $('pairHint').hidden = !passage;
  $('mapTitle').textContent = passage ? 'Relative motion' : 'Orbital plane';
  $('plane').textContent = passage ? 'XY · AU · origin ' + state.names[passage.i] : 'XY · AU';
  geometry = passage
    ? drawPassage($('orbits'), current, frameIndex, passage, radius)
    : drawOrbits($('orbits'), frame, state.names, selected, radius);
  updateField();
  transforms.history = plot(
    $('history'),
    frames,
    fine,
    frameIndex,
    (f) => (key === 'pair' ? separation(f, passage ?? current.stats.closest) : f.bodies[selected][key]),
    color(selected),
  );
  transforms.energy = plot($('energy'), frames, fine, frameIndex, (f) => f.dE, '#6fe2cc');
}
$('inspect').onclick = () => {
  pause();
  const { stop, closest } = current.stats;
  passage = stop && stop.kind !== 'migration endpoint' ? stop : closest;
  frameIndex = frameAt(passage.time);
  selected = passage.j;
  $('planet').value = selected;
  $('quantity').value = 'pair';
  passage = { ...passage };
  passage.playRate = $('speed').value;
  passage.lo = passage.hi = frameIndex;
  const nearby = (i) => separation(current.frames[i], passage) < passage.distance * 2.5;
  while (passage.lo > 0 && nearby(passage.lo - 1)) passage.lo--;
  while (passage.hi < current.frames.length - 1 && nearby(passage.hi + 1)) passage.hi++;
  const span = current.frames[passage.hi].time - current.frames[passage.lo].time;
  if (!span) {
    passage.lo = Math.max(0, frameIndex - 1);
    passage.hi = Math.min(current.frames.length - 1, frameIndex + 1);
  }
  if (span) $('speed').value = span < 0.005 ? '0.0001' : span < 0.5 ? '0.01' : '1';
  $('pairHint').textContent =
    'XY offsets from ' +
    current.state.names[passage.i] +
    (span
      ? '. Dots show saved positions.'
      : '. Only one sample near this approach. Shorten the run to save more detail.') +
    (current.settings.stopAU || current.state.radii?.[passage.i] || current.state.radii?.[passage.j]
      ? ' The dashed circle marks the stop distance. Contact uses 3D separation.'
      : '');
  fit();
};
$('return').onclick = () => {
  pause();
  $('speed').value = passage.playRate;
  passage = null;
  fit();
};
$('planet').onchange = () => {
  selected = Number($('planet').value);
  draw();
};
$('quantity').onchange = draw;
$('field').onchange = () => {
  if (current) updateField();
};
$('orbits').onclick = (e) => {
  const point = geometry?.hits.find((p) => Math.hypot(p.x - e.offsetX, p.y - e.offsetY) < 17);
  if (point) {
    selected = point.id;
    $('planet').value = selected;
    draw();
  }
};
$('orbits').onpointermove = (e) => {
  if (!geometry) return;
  const { w, h, scale } = geometry;
  const x = (e.offsetX - w / 2) / scale,
    y = (h / 2 - e.offsetY) / scale;
  let text = '(' + unit(x) + ', ' + unit(y) + ') AU';
  if (fieldResult) {
    const f = fieldResult;
    const k = Math.floor(x / f.au + f.w / 2) + f.w * Math.floor(f.h / 2 - y / f.au);
    if (Number.isFinite(f.values[k])) text += ' · ' + exp(f.values[k]);
  }
  $('pointer').hidden = false;
  $('pointer').textContent = text;
};
$('orbits').onpointerleave = () => {
  $('pointer').hidden = true;
};
new ResizeObserver(draw).observe($('map'));
function seek(index) {
  if (current && frameIndex !== index) {
    frameIndex = index;
    draw();
  }
}
function frameAt(t) {
  const { frames } = current;
  let lo = 0,
    hi = frames.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].time < t) lo = mid;
    else hi = mid;
  }
  return t - frames[lo].time < frames[hi].time - t ? lo : hi;
}
for (const id of ['history', 'energy']) {
  $(id).onclick = (e) => {
    if (!current) return;
    pause();
    seek(
      frameAt(
        transforms[id](e.offsetX / $(id).getBoundingClientRect().width) * current.frames.at(-1).time,
      ),
    );
  };
}
let animation;
function pause() {
  playing = false;
  cancelAnimationFrame(animation);
  $('play').replaceChildren(icon('play'));
  $('play').ariaLabel = 'Play';
}
$('rewind').onclick = () => {
  pause();
  seek(passage?.lo ?? 0);
};
$('scrub').oninput = () => {
  pause();
  seek(+$('scrub').value);
};
$('play').onclick = () => {
  if (!current || playing) return pause();
  const start = passage?.lo ?? 0,
    lastIndex = passage?.hi ?? current.frames.length - 1;
  if (frameIndex >= lastIndex || frameIndex < start) seek(start);
  const endTime = current.frames[lastIndex].time;
  playing = true;
  $('play').replaceChildren(icon('pause'));
  $('play').ariaLabel = 'Pause';
  let last = performance.now(),
    t = active().time;
  const tick = (now) => {
    t += (Math.max(0, now - last) / 1000) * Number($('speed').value);
    last = now;
    if (!computing || t >= endTime) seek(frameAt(Math.min(endTime, t)));
    if (t >= endTime) pause();
    else animation = requestAnimationFrame(tick);
  };
  animation = requestAnimationFrame(tick);
};
document
  .querySelectorAll('.close')
  .forEach((btn) => (btn.onclick = () => btn.closest('dialog').close()));
$('disk').onclick = async () => {
  pause();
  try {
    await previewDisk();
  } catch (error) {
    warn(error.message);
  }
};
$('methods').onclick = () => {
  pause();
  $('guide').showModal();
};
$('export').onclick = () => {
  pause();
  $('saveFrame').disabled = Boolean(active().stop);
  $('snapshotInfo').textContent = active().stop
    ? 'This is a terminal state. Save the series or select an earlier frame to restart.'
    : 'Base state at Lab epoch ' +
      num(current.state.epoch + active().time) +
      ' yr. Includes both source clocks for Accreto states.';
  $('saveField').disabled = !fieldResult;
  $('exports').showModal();
};
$('saveRun').onclick = () => saveState(current);
$('saveFrame').onclick = () => saveState(current, frameIndex);
$('saveData').onclick = () => saveSeries(current);
$('saveField').onclick = () => saveGrid(fieldResult, current.state.epoch + active().time);
function loadState(state, settings) {
  restore({ years: 2, resolution: 256, ...settings }, settings?.compare ?? true);
  run(state, null);
}
function choose(states) {
  $('choices').replaceChildren(
    ...states.map((state) => {
      const button = document.createElement('button');
      button.textContent =
        state.name + ' · ' + state.source.profile + ' · ' + num(state.source.age_myr) + ' Myr';
      button.onclick = () => {
        $('chooser').close();
        loadState(state);
      };
      return button;
    }),
  );
  $('chooser').showModal();
}
$('import').onclick = () => {
  pause();
  $('file').click();
};
$('file').onchange = async () => {
  try {
    await readFile($('file').files[0], choose, loadState);
  } catch (error) {
    warn('Import failed. ' + error.message);
  }
  $('file').value = '';
};
function addRow(row) {
  const tr = $('rows').insertRow();
  if (row.length === 8) row = [...row, 0];
  row.forEach((value, i) => {
    const input = document.createElement('input');
    input.required = true;
    input.type = i ? 'number' : 'text';
    input.step = 'any';
    input.value = value;
    input.setAttribute(
      'aria-label',
      [
        'Name',
        'Earth masses',
        'Semi-major axis',
        'Eccentricity',
        'Inclination',
        'Node',
        'Argument of periapsis',
        'True anomaly',
        'Radius AU',
      ][i],
    );
    tr.insertCell().append(input);
  });
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = '×';
  remove.ariaLabel = 'Remove body';
  remove.onclick = () => tr.remove();
  tr.insertCell().append(remove);
}
$('edit').onclick = () => {
  pause();
  $('editError').textContent = '';
  $('star').value = elements.star;
  $('hostRadius').value = elements.hostRadius ?? 0;
  $('rows').replaceChildren();
  elements.planets.forEach(addRow);
  $('bodyEditor').showModal();
};
$('add').onclick = () => addRow(['Body ' + ($('rows').rows.length + 1), 1, 2, 0, 0, 0, 0, 0]);
$('editForm').onsubmit = (e) => {
  e.preventDefault();
  try {
    const planets = [...$('rows').rows].map((tr) =>
      [...tr.querySelectorAll('input')].map((input, i) =>
        i ? input.valueAsNumber : input.value.trim(),
      ),
    );
    const initial = {
      name: 'Custom system',
      star: $('star').valueAsNumber,
      hostRadius: $('hostRadius').valueAsNumber,
      typeIIControl: Boolean(elements.reference || elements.typeIIControl),
      planets,
    };
    const state = synthetic(initial);
    configure(state);
    $('bodyEditor').close();
    run(state, initial);
  } catch (error) {
    $('editError').textContent = error.message;
  }
};
options();
populate(setup, elements);
run();
