import {
  axes,
  histogram,
  isCore,
  lineage,
  medianInterval,
  observations,
  profile,
  statistics,
} from './analysis-data.js';
import { keys, reference, verifyCheckpoint } from './study.js';
import { figure } from './charts.js';
import { save } from './io.js';
import revision from './revision.js';
import init, { Solids } from './lab.js';

const $ = (id) => document.getElementById(id);
const create = (name, text) => {
  const node = document.createElement(name);
  if (text !== undefined) node.textContent = text;
  return node;
};
const fmt = (value, places = 4) =>
  value == null ? '—' : value.toLocaleString('en-GB', { maximumFractionDigits: places });
const sci = (value) => (value === 0 ? '0' : value.toExponential(3));
const delta = (value, places = 4) =>
  value == null
    ? '—'
    : (value >= 0.5 * 10 ** -places ? '+' : '') +
      fmt(Math.abs(value) < 0.5 * 10 ** -places ? 0 : value, places);
const elapsed = (t) => fmt(t, 3) + ' yr';
const measures = {
  solid: 'Solids (M⊕)',
  largest: 'Largest body (M⊕)',
  cores: 'Protoplanets',
  packets: 'Super-planetesimals',
  fraction: 'Protoplanet mass fraction',
};
const query = new URLSearchParams(location.search);
const tabs = [...document.querySelectorAll('[data-view]')];
let view = query.get('view'),
  selected = query.get('run') || '2005-8';
if (!tabs.some((tab) => tab.dataset.view === view)) view = 'ensemble';
let study,
  drift,
  current,
  data,
  loaded,
  chart,
  request = 0;
const diskName = () =>
  'Seed ' + data.settings.seed + ' · ' + data.settings.days + ' d · ' + elapsed(data.snapshot.years);
const stem = () => data.settings.seed + '-' + data.settings.days + 'd-' + data.snapshot.years + 'yr';
$('build').textContent = 'Accreto Lab · ' + revision.slice(0, 8);

function section(title, caption) {
  const card = create('section');
  card.className = 'panel';
  card.append(create('h2', title));
  if (caption) card.append(create('p', caption));
  $('details').append(card);
  return card;
}
function table(parent, columns, rows) {
  const wrapper = create('div'),
    table = create('table');
  wrapper.className = 'table';
  wrapper.tabIndex = 0;
  const header = table.createTHead().insertRow();
  for (const col of columns) {
    const th = create('th', col);
    th.scope = 'col';
    header.append(th);
  }
  const body = table.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    for (const cell of row) tr.insertCell().append(cell ?? '—');
  }
  wrapper.append(table);
  parent.append(wrapper);
}
function numbers(pairs) {
  $('numbers').replaceChildren(
    ...pairs.map(([label, value]) => {
      const cell = create('div', label);
      cell.append(create('b', value));
      return cell;
    }),
  );
}
function updateLink() {
  const state = new URLSearchParams({ view });
  if (!$('picker').hidden) state.set('run', selected);
  if ($('measure').selectedIndex > 0) state.set('measure', $('measure').value);
  history.replaceState(null, '', '?' + state);
}
function introduction(title, desc, label, options, render) {
  $('question').textContent = title;
  $('context').textContent = desc;
  $('choice').textContent = label;
  $('measure').replaceChildren(...options.map(([value, name]) => new Option(name, value)));
  const requested = query.get('measure');
  if (query.get('view') === view && options.some(([value]) => String(value) === requested))
    $('measure').value = requested;
  query.delete('measure');
  $('measure').onchange = () => {
    $('details').replaceChildren();
    render($('measure').value);
    updateLink();
  };
  $('measure').onchange();
}
function csv(name, rows) {
  save(name + '.csv', rows.map((row) => row.join(',')).join('\n') + '\n', 'text/csv');
}
function draw() {
  if (!chart || !$('figure').clientWidth) return;
  $('figure').replaceChildren(figure(chart, Math.max(350, $('figure').clientWidth)));
}
new ResizeObserver(draw).observe($('figure'));
function plot(spec, caption, name, download) {
  chart = spec;
  $('figureTitle').textContent = spec.title;
  $('caption').textContent = caption;
  $('vector').onclick = () =>
    save(
      name + '.svg',
      new XMLSerializer().serializeToString(figure(spec, 1100, true)),
      'image/svg+xml',
    );
  $('download').onclick = download;
  draw();
}

function ensemble() {
  const { runs, years } = study;
  const paper = reference.find((p) => p.years === years);
  const baseline = runs.filter((r) => r.days === 8);
  const hits = baseline.filter((r) => r.star > 0).length;
  const caps = [8, 4, 2].filter((d) => runs.some((r) => r.days === d));
  const epoch = elapsed(years);
  introduction(
    'How does the disk compare at ' + epoch + '?',
    baseline.length +
      ' independent seeds at the published 8-day step cap. ' +
      (hits ? hits + ' transferred mass to the star.' : 'None transferred mass to the star.') +
      ' Finer steps reuse the same starting orbits. ' +
      (paper
        ? 'Table 2 gives one rounded outcome for Scenario ' + paper.scenario + '.'
        : 'This epoch has no Table 2 comparison.'),
    'Quantity',
    Object.entries(measures),
    (key) => {
      const stats = statistics(baseline.map((r) => r[key]));
      numbers([
        ['8 d · mean', fmt(stats.mean)],
        ['Middle 50% of seeds', fmt(stats.p25) + ' – ' + fmt(stats.p75)],
        ['Table 2', fmt(paper?.[key])],
        ['Mean − paper', paper ? delta(stats.mean - paper[key]) : '—'],
      ]);
      const seeds = baseline.map((r) => r.seed);
      const limits = [Math.min(...seeds) - 0.45, Math.max(...seeds) + 0.45];
      // Small fixed offsets make coincident measurements distinguishable.
      const series = caps.map((days) => ({
        name: days + ' d (n = ' + runs.filter((r) => r.days === days).length + ')',
        mode: 'points',
        values: runs
          .filter((r) => r.days === days)
          .map((r) => [
            r.seed + { 8: -0.16, 4: 0, 2: 0.16 }[days],
            +r[key].toPrecision(12),
            'Seed ' + r.seed,
          ]),
      }));
      if (paper)
        series.push({ name: 'Table 2', guide: true, values: limits.map((x) => [x, paper[key]]) });
      plot(
        {
          title: measures[key] + ' by initial seed',
          source: 'Fogg & Nelson (2005) · pre-giant disk · ' + epoch,
          x: 'Initial seed',
          y: measures[key],
          xticks: seeds,
          xlim: limits,
          series,
        },
        (key === 'solid' && paper && !runs.some((r) => r.star > 0)
          ? 'All ' +
            runs.length +
            ' runs retained their initial mass. The paper reports about ' +
            fmt(24.8 - paper.solid, 1) +
            ' M⊕ lost. See Drift checks for the isolated controls. '
          : '') +
          'Markers are offset within each seed. The dashed line marks the published value when available.',
        'ensemble-' + key,
        () => {
          const link = create('a');
          link.href = './ensemble/runs.csv';
          link.download = 'accreto-lab-runs.csv';
          link.click();
        },
      );
      const summaries = [
        [
          'quantity',
          'cap_days',
          'statistic',
          'n',
          'mean',
          'sample_sd',
          'min',
          'q25',
          'median',
          'q75',
          'max',
          'paper',
          'mean_minus_paper',
          'median_ci_low',
          'median_ci_high',
          'coverage_at_least',
        ],
      ];
      const group = section(
        'Spread between initial disks',
        'The middle 50% uses linearly interpolated quartiles. SD is the sample standard deviation. The median confidence interval uses the second to ninth ordered results for ten independent seeds (at least 97.85% coverage under this model). Smaller groups cannot give 95% coverage with a finite distribution-free interval.',
      );
      const rows = [];
      function summary(d, k, paired) {
        const values = observations(runs, d, k, paired);
        const s = statistics(values),
          ci = medianInterval(values);
        const target = paired ? null : paper?.[k];
        const difference = target != null ? s.mean - target : null;
        summaries.push([
          k,
          d,
          paired ? 'fine_minus_coarse' : 'absolute',
          s.n,
          s.mean,
          s.sd,
          s.min,
          s.p25,
          s.median,
          s.p75,
          s.max,
          target,
          difference,
          ci?.low,
          ci?.high,
          ci?.coverage,
        ]);
        const format = paired ? delta : fmt;
        return [
          measures[k],
          paired ? d + ' − ' + 2 * d + ' d' : d + ' d',
          s.n,
          format(s.mean),
          fmt(s.sd),
          format(s.median),
          format(s.p25) + ' … ' + format(s.p75),
          format(s.min) + ' … ' + format(s.max),
          ...(paired
            ? []
            : [fmt(target), delta(difference), ci ? fmt(ci.low) + ' … ' + fmt(ci.high) : '—']),
        ];
      }
      for (const k of keys) for (const d of caps) rows.push(summary(d, k, false));
      const headings = ['Quantity', 'Step', 'n', 'Mean', 'SD', 'Median', 'Middle 50%', 'Range'];
      table(group, [...headings, 'Paper', 'Mean − paper', 'Median CI'], rows);
      const paired = section(
        'What changes when the step is halved?',
        'Each difference pairs the same seed at two caps, finer minus coarser. Few pairs and chaotic encounters limit any claim of convergence.',
      );
      table(
        paired,
        headings,
        keys.flatMap((k) => caps.filter((d) => d !== 8).map((d) => summary(d, k, true))),
      );
      const button = create('button', 'Statistics · CSV');
      button.id = 'stats';
      button.onclick = () => csv('statistics', summaries);
      paired.append(button);
      const check = section(
        'How accurate are the short restarts?',
        'REBOUND IAS15 checks eight days from each of the 18 endpoints. Errors decrease with refinement. In seed 2012, two protoplanets orbit one another every 4.79 hours. The relative position error reaches 3.35% of their separation at the 8-day cap and 0.052% at a 3-hour cap. These checks cannot bound the preceding 100,000 years.',
      );
      const methods = create('a', 'Restart errors and tight-pair measurements ↗');
      methods.href =
        'https://github.com/tre-systems/accreto-lab/blob/main/docs/ensemble.md#rebound-restart-checks';
      methods.target = '_blank';
      methods.rel = 'noopener';
      check.append(methods);
      table(
        section(
          'Inspect a disk',
          'Select a seed and step to trace the growth of its largest protoplanet. A packet is one super-planetesimal.',
        ),
        [
          'Seed · cap',
          'Solids (M⊕)',
          'Star (M⊕)',
          'Largest (M⊕)',
          'Protoplanets',
          'Packets',
          'Fraction',
          'Min. q (AU)',
        ],
        runs.map((r) => {
          const link = create('button', r.seed + ' · ' + r.days + ' d →');
          link.onclick = () => navigate('growth', r.id);
          return [
            link,
            fmt(r.solid),
            fmt(r.star),
            fmt(r.largest),
            r.cores,
            fmt(r.packets),
            fmt(r.fraction),
            fmt(r.minQ),
          ];
        }),
      );
    },
  );
}

function growth() {
  const roots = lineage(data.events);
  const name = (id) => (id ? 'Protoplanet #' + id : 'Stellar captures');
  introduction(
    'Where did the mass come from?',
    'Choose a surviving body to see every direct impact and the earlier mergers of its donors. Origin follows the starting side of the 2.7 AU snowline.',
    'Remnant · mass (M⊕)',
    roots.map((b) => [b.id, name(b.id) + ' · ' + fmt(b.m)]),
    (id) => {
      const body = roots.find((b) => b.id === Number(id));
      const initialIce = body.id > 3402 ? body.initial : 0;
      let rocky = body.initial - initialIce,
        icy = initialIce;
      const series = ['Total', 'Rocky origin', 'Icy origin'].map((name, i) => ({
        name,
        mode: 'step',
        values: [[0, [body.initial, rocky, icy][i]]],
      }));
      const rows = [];
      function trace(b) {
        for (const { years, child, after, distance, speed } of b.children) {
          rows.push([
            years,
            b.id,
            child.id,
            isCore(child.id) ? 'protoplanet' : 'packet',
            child.id > 3402 ? 'icy' : 'rocky',
            child.initial,
            child.m,
            child.ice,
            after,
            distance,
            speed,
          ]);
          trace(child);
        }
      }
      trace(body);
      for (const { years, child, after } of body.children) {
        rocky += child.m - child.ice;
        icy += child.ice;
        series.forEach((s, i) => s.values.push([years, [after, rocky, icy][i]]));
      }
      for (const s of series) s.values.push([data.snapshot.years, s.values.at(-1)[1]]);
      numbers([
        [body.id ? 'Final mass' : 'Stellar gain', fmt(body.m) + ' M⊕'],
        ['Rocky origin', fmt(rocky) + ' M⊕'],
        ['Icy origin', fmt(icy) + ' M⊕'],
        ['Direct / all impacts', body.children.length + ' / ' + rows.length],
      ]);
      const file = stem() + '-body-' + id;
      plot(
        {
          title: name(body.id) + ' · mass history',
          source: diskName(),
          x: 'Integrated time (yr)',
          y: 'Mass (M⊕)',
          series,
          xlim: [0, data.snapshot.years || 1],
          ylim: [0],
        },
        'Each step marks a direct transfer. Origin refers to the initial disk zone. Volatile content is unknown. Coincident curves overlap.',
        file,
        () =>
          csv(file, [
            [
              'yr',
              'receiver_id',
              'donor_id',
              'donor_type',
              'donor_zone',
              'donor_initial_ME',
              'transfer_ME',
              'icy_origin_ME',
              'receiver_total_ME',
              'distance_AU',
              'speed_AU_yr',
            ],
            ...rows.sort((a, b) => a[0] - b[0]),
          ]),
      );
      const tree = section(
        'Merger tree',
        'Open a donor to trace its earlier impacts. Masses are in M⊕. For the star the running total counts only disk material.',
      );
      const container = create('div');
      container.className = 'tree';
      tree.append(container);
      function branch(node, b) {
        node.append(
          create(
            'p',
            name(b.id) +
              ' · initial ' +
              fmt(b.initial) +
              (b.id ? (b.id > 3402 ? ' · icy' : ' · rocky') : ''),
          ),
        );
        for (const { years, child, after } of b.children) {
          const label =
            elapsed(years) +
            ' · ' +
            (isCore(child.id) ? name(child.id) : 'Packet #' + child.id) +
            ' · +' +
            fmt(child.m) +
            ' (' +
            fmt(child.ice) +
            ' icy) → ' +
            fmt(after);
          if (isCore(child.id)) {
            const item = create('details');
            item.append(create('summary', label));
            branch(item, child);
            node.append(item);
          } else node.append(create('p', label));
        }
      }
      branch(container, body);
      if (!rows.length) container.append(create('p', 'No impacts recorded for this body.'));
    },
  );
}

function profiles() {
  const points = data.profiles;
  const slider = $('epoch');
  slider.max = points.length - 1;
  slider.value = slider.max;
  $('timeline').hidden = points.length === 1;
  introduction(
    'How has the disk redistributed material?',
    (points.length > 1
      ? 'Move the epoch slider to inspect ' + points.length + ' measured snapshots. '
      : 'Only the final state is available. ') +
      'The minimum radius r is instantaneous. Pericentre q is inferred from the osculating orbit and can change before arrival.',
    'Distribution',
    [
      ['radial', 'Surface density'],
      ['eccentricity', 'Eccentricity'],
      ['inclination', 'Inclination'],
    ],
    (key) => {
      const { step, bins, name, units, layers } = axes[key];
      const radial = key === 'radial';
      const boundary = step * bins;
      const hist = points.map((p) => histogram(p, key));
      const peak = hist.reduce((max, layers) => Math.max(max, ...layers.flat()), 0);
      const title = radial ? 'Surface density' : key === 'inclination' ? 'Inclination' : 'Eccentricity';
      const exportAll = () => {
        const rows = [
          [
            'yr',
            'population',
            'lower_inclusive',
            'upper_exclusive',
            radial ? 'mass_ME' : 'count',
            radial ? 'density_ME_per_AU2' : 'class_percent',
          ],
        ];
        points.forEach((p, j) =>
          layers.forEach((layer, k) =>
            p[key][k].forEach((n, i) => {
              rows.push([p.years, layer, i * step, i < bins ? (i + 1) * step : '', n, hist[j][k][i]]);
            }),
          ),
        );
        csv(stem() + '-' + key, rows);
      };
      slider.oninput = () => {
        const j = Number(slider.value),
          p = points[j];
        const time = elapsed(p.years);
        $('time').textContent = time;
        const overflow = p[key].map((layer) => layer[bins]);
        const mass = p.radial.flat().reduce((sum, m) => sum + m, 0);
        numbers([
          ['Remaining solids', fmt(mass) + ' M⊕'],
          ['Min. radius', fmt(p.minR) + ' AU'],
          ['Min. pericentre', fmt(p.minQ) + ' AU'],
          ['Star gained', fmt(p.star) + ' M⊕'],
        ]);
        const series = layers.map((layer, k) => {
          const heights = hist[j][k];
          const values = heights.map((v, i) => [step * i, v]);
          values.push([boundary, heights.at(-1)]);
          return { name: layer, values, mode: 'step' };
        });
        const suffix = radial ? ' M⊕' : ' bodies';
        plot(
          {
            title: title + ' · ' + time,
            source: diskName(),
            x: name,
            y: units,
            series,
            xlim: [0, boundary],
            ylim: [0, (peak || 1) * 1.05],
          },
          (radial
            ? 'Cylindrical annuli of width 0.1 AU. Density is mass divided by annular area.'
            : 'Percentages use all members of each class. Inclination is relative to the initial disk plane.') +
            ' The overflow bin (≥ ' +
            fmt(boundary) +
            (radial ? ' AU' : key === 'inclination' ? '°' : '') +
            ') contains ' +
            overflow
              .map((n, k) => fmt(n) + suffix + ' (' + layers[k].toLowerCase() + ')')
              .join(' and ') +
            '. The CSV includes every epoch and overflow bin.',
          stem() + '-' + key + '-' + p.years,
          exportAll,
        );
        $('details').replaceChildren();
        const indices = [...new Set([0, j, points.length - 1])].sort((a, b) => a - b);
        const card = section(
          'Inner disk',
          'Each row sums the rocky and icy contributions inside a cylinder centred on the star. Short excursions between samples can escape this census.',
        );
        table(
          card,
          ['Epoch', 'R < 0.2 AU (M⊕)', 'R < 0.4 AU (M⊕)', 'Min. r (AU)', 'Min. q (AU)', 'Star (M⊕)'],
          indices.map((i) => {
            const point = points[i];
            const inside = (n) =>
              point.radial.reduce((sum, layer) => layer.slice(0, n).reduce((s, x) => s + x, sum), 0);
            return [
              elapsed(point.years),
              fmt(inside(2)),
              fmt(inside(4)),
              fmt(point.minR, 6),
              fmt(point.minQ, 6),
              fmt(point.star),
            ];
          }),
        );
      };
      slider.oninput();
    },
  );
}

function budgets() {
  const points = data.profiles;
  const first = points[0],
    end = points.at(-1);
  const labels = ['Energy', 'Lx', 'Ly', 'Lz'];
  const dimensions = ['M⊕ AU² yr⁻²', ...Array(3).fill('M⊕ AU² yr⁻¹')];
  const change = (p, i) => p.budget[i] - first.budget[i];
  const transfers = (p, i) => p.jumps[i] - first.jumps[i];
  const remaining = (p) => p.radial.flat().reduce((s, m) => s + m, 0);
  function exportAll() {
    const columns = ['yr', 'solid_ME', 'star_ME', 'residual_ME', 'min_r_AU', 'min_q_AU'];
    const names = ['E_ME_AU2_yr2', 'Lx_ME_AU2_yr', 'Ly_ME_AU2_yr', 'Lz_ME_AU2_yr'];
    const rows = points.map((p) => [
      p.years,
      remaining(p),
      p.star,
      remaining(p) + p.star - 24.81,
      p.minR,
      p.minQ,
      ...p.budget,
      ...p.jumps,
    ]);
    csv(stem() + '-budgets', [[...columns, ...names, ...names.map((n) => 'jump_' + n)], ...rows]);
  }
  introduction(
    'What changes at impacts and between them?',
    'Barycentric orbital energy and angular momentum include the star and all interacting pairs. The model omits packet–packet forces, spin and internal binding.',
    'Budget',
    [
      ...labels.map((label, i) => [String(i), i ? 'Angular momentum · ' + label : label]),
      ['mass', 'Mass transferred to star'],
      ['sink', 'Approach to star'],
    ],
    (key) => {
      const residual = remaining(end) + end.star - 24.81;
      numbers([
        ['Solids', fmt(remaining(end)) + ' M⊕'],
        ['Star gained', fmt(end.star) + ' M⊕'],
        ['Mass residual (M⊕)', sci(residual)],
        ['First sample', elapsed(first.years)],
      ]);
      const times = points.map((p) => p.years);
      const series = (name, f) => ({ name, values: points.map((p) => [p.years, f(p)]) });
      const spec = {
        x: 'Integrated time (yr)',
        source: diskName(),
        xlim: [times[0], times.at(-1) || 1],
      };
      let caption;
      if (key === 'mass') {
        spec.title = 'Cumulative stellar accretion';
        spec.y = 'Mass (M⊕)';
        const values = [[first.years, first.star]];
        let total = first.star;
        for (let j = 0; j < data.events.length; j += 8) {
          if (data.events[j] > first.years && data.events[j + 1] === 0) {
            total += data.events[j + 3];
            values.push([data.events[j], total]);
          }
        }
        values.push([end.years, end.star]);
        spec.series = [{ name: 'Host gain', values, mode: 'step' }];
        spec.ylim = [0, Math.max(total * 1.08, 0.0025)];
        caption =
          'The host receives a body when its centre reaches 0.1 AU. The residual is solid mass plus stellar gain minus the initial 24.81 M⊕.';
      } else if (key === 'sink') {
        spec.title = 'Closest sampled approach';
        spec.y = 'Distance (AU)';
        spec.series = [
          series('Radius', (p) => p.minR),
          series('Pericentre', (p) => p.minQ),
          { ...series('Sink', () => 0.1), guide: true },
        ];
        caption =
          'Each point is the minimum across surviving bodies at that epoch. The two minima can belong to different bodies. Sampled distances can miss a brief close pass.';
      } else {
        const i = Number(key);
        spec.title = 'Change in ' + labels[i] + ' since ' + elapsed(first.years);
        spec.y = dimensions[i];
        spec.series = [
          series('Total', (p) => change(p, i)),
          series('Impacts', (p) => transfers(p, i)),
          series('Between impacts', (p) => change(p, i) - transfers(p, i)),
        ];
        caption =
          'Impacts sum the measured jumps across individual mergers and stellar captures. Changes between them include numerical error' +
          (data.settings.drag
            ? ' and gas drag. This curve cannot isolate the integration error.'
            : '. Gas drag is disabled.');
      }
      if (points.length === 1)
        caption = 'Only one epoch is available. Earlier orbital budgets are unknown. ' + caption;
      plot(spec, caption, stem() + '-budget-' + key, exportAll);
      table(
        section(
          'Orbital budget',
          'All changes use the first available sample as the baseline. The CSV provides absolute values and cumulative impact jumps for each sample.',
        ),
        ['Quantity', 'First', 'Last', 'Total change', 'Impacts', 'Between impacts'],
        labels.map((label, i) => [
          label + ' (' + dimensions[i] + ')',
          ...[
            first.budget[i],
            end.budget[i],
            change(end, i),
            transfers(end, i),
            change(end, i) - transfers(end, i),
          ].map(sci),
        ]),
      );
    },
  );
}

function innermost() {
  const [header, ...rows] = drift.trace
    .trim()
    .split('\n')
    .map((line) => line.split(','));
  const samples = rows.map((row) =>
    Object.fromEntries(header.map((field, i) => [field, Number(row[i])])),
  );
  const last = samples.at(-1);
  const name = 'Seed ' + last.seed + ' · packet #' + last.packet_id;
  numbers([
    ['Initial a', fmt(samples[0].a_AU, 6) + ' AU'],
    ['Full disk at 100 kyr', fmt(last.a_AU, 6) + ' AU'],
    ['Isolated IAS15', fmt(last.isolated_ias15_a_AU, 6) + ' AU'],
    ['Isolated Lab', fmt(last.isolated_lab_a_AU, 6) + ' AU'],
  ]);
  const track = (name, key) => ({ name, values: samples.map((p) => [p.yr, p[key]]) });
  plot(
    {
      title: 'Innermost surviving packet · ' + name,
      source: '8 d cap · full disk and isolated controls from the same starting state',
      x: 'Integrated time (yr)',
      y: 'Semimajor axis (AU)',
      xlim: [0, last.yr],
      series: [
        track('Full disk', 'a_AU'),
        track('Isolated IAS15', 'isolated_ias15_a_AU'),
        track('Isolated Lab', 'isolated_lab_a_AU'),
        {
          name: 'Sink radius',
          guide: true,
          values: [
            [0, 0.1],
            [last.yr, 0.1],
          ],
        },
      ],
    },
    'This packet had the smallest final radius in the study. Both isolated runs replay its initial coordinates with the other solids removed. Their curves overlap. Capture depends on instantaneous radius, shown in the table.',
    'inner-orbit',
    () => csv('inner-orbit', [header, ...rows]),
  );
  const card = section(
    'How much does the surrounding disk matter?',
    'This example was selected after examining all endpoints. It shows additional inward transport in the interacting disk. It cannot establish how often that happens or identify the mechanism. The CSV includes all 101 samples and the circular prediction.',
  );
  table(
    card,
    [
      'Epoch',
      'Radius (AU)',
      'Disk a (AU)',
      'Disk e',
      'Disk q (AU)',
      'Isolated IAS15 a (AU)',
      'Lab − IAS15, isolated (AU)',
    ],
    samples
      .filter((_, i) => i % 10 === 0)
      .map((p) => [
        elapsed(p.yr),
        fmt(p.r_AU, 6),
        fmt(p.a_AU, 6),
        fmt(p.e, 6),
        fmt(p.q_AU, 6),
        fmt(p.isolated_ias15_a_AU, 6),
        sci(p.isolated_lab_a_AU - p.isolated_ias15_a_AU),
      ]),
  );
  const inspect = create('button', 'Inspect seed ' + last.seed + ' →');
  inspect.onclick = () => navigate('profiles', last.seed + '-' + last.cap_days);
  card.append(inspect);
}

function checks() {
  const { orbits, sink, crossing } = drift;
  const cases = orbits.filter((r) => r.days === 8 && r.years === 1);
  const label = (r) =>
    r.a0 + ' AU · ' + (r.density === 3 ? 'rocky' : 'icy') + ' · ' + (r.e ? 'e = ' + r.e : 'circular');
  introduction(
    'Does gas drag produce the expected inward drift?',
    'One packet with a physical planetesimal radius of 10 km per test. Lab uses the same hybrid integrator as the ensemble. REBOUND IAS15 uses an independent drag calculation in cgs units. The near-circular prediction integrates the headwind torque.',
    'Initial orbit',
    [...cases.map((r, i) => [i, label(r)]), ['inner', 'Full disk · innermost packet']],
    (index) => {
      if (index === 'inner') return innermost();
      const start = cases[index];
      const samples = orbits.filter((r) => r.a0 === start.a0 && r.e === start.e);
      const end = samples.filter((r) => r.years === 100000);
      const error = (r) => r.lab - r.ias15;
      numbers([
        ['IAS15 at 100 kyr', fmt(end[0].ias15, 8) + ' AU'],
        ['Torque prediction', start.e ? 'Outside model' : fmt(end[0].circular, 8) + ' AU'],
        ['8 d − IAS15 (AU)', sci(error(end[0]))],
        ['2 d − IAS15 (AU)', sci(error(end[2]))],
      ]);
      const series = end.map(({ days }) => ({
        name: days + ' d',
        values: samples.filter((r) => r.days === days).map((r) => [r.years, error(r)]),
      }));
      const name = 'drift-' + index;
      plot(
        {
          title: 'Semimajor axis residual · ' + label(start),
          source:
            'ρ = ' + start.density + ' g cm⁻³ · i = ' + start.inc + ' rad · independent IAS15 control',
          x: 'Integrated time (yr)',
          y: 'Lab − IAS15 (AU)',
          series,
          xlim: [0, 100000],
        },
        'Initial inclination ' +
          start.inc +
          ' rad. Lines connect eight measurements per step cap. The reference checks an isolated orbit. Many-body scattering and collisions require separate tests.',
        name,
        () =>
          csv('drift', [
            [
              'a0_AU',
              'density_g_cm3',
              'e',
              'inc_rad',
              'yr',
              'cap_days',
              'lab_AU',
              'ias15_AU',
              'circular_AU',
            ],
            ...orbits.map((r) => [
              r.a0,
              r.density,
              r.e,
              r.inc,
              r.years,
              r.days,
              r.lab,
              r.ias15,
              r.circular,
            ]),
          ]),
      );
      table(
        section(
          'Inward drift at 100,000 years',
          'The circular torque approximation applies only to coplanar, initially circular controls.',
        ),
        ['Cap', 'Lab a (AU)', 'IAS15 a (AU)', 'Torque a (AU)', 'Lab − IAS15 (AU)', 'Lab − torque (AU)'],
        end.map((r) => [
          r.days + ' d',
          fmt(r.lab, 12),
          fmt(r.ias15, 12),
          fmt(r.circular, 12),
          sci(error(r)),
          start.e ? '—' : sci(r.lab - r.circular),
        ]),
      );
      const card = section(
        'When does a rocky body reach 0.1 AU?',
        'These two circular controls always use rocky material. One starts just outside the sink for an IAS15 timing check. The other begins at the inner disk edge and reaches the star well after Scenario I.',
      );
      table(
        card,
        ['Start', 'Cap', 'Lab (yr)', 'Reference', 'Reference (yr)', 'Lab − reference (yr)'],
        [...sink, ...crossing].map((r) => [
          r.ias15 ? '0.10001 AU' : '0.4 AU',
          r.days + ' d',
          fmt(r.lab, 8),
          r.ias15 ? 'IAS15' : 'Torque',
          fmt(r.ias15 ?? r.circular, 8),
          sci(r.lab - (r.ias15 ?? r.circular)),
        ]),
      );
      const link = create('a', 'All controls · JSON');
      link.href = './drift.json';
      link.download = 'accreto-lab-drift.json';
      card.append(link);
    },
  );
}

async function fetchFile(path) {
  const response = await fetch(path);
  if (!response.ok) throw Error('Could not load ' + path + '.');
  return response;
}
async function digest(bytes) {
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('');
}
async function decode(bytes, record) {
  const compressed = new Uint8Array(bytes)[0] === 31;
  if (record && compressed && (await digest(bytes)) !== record.sha256)
    throw Error('Compressed checkpoint checksum failed.');
  const raw = compressed
    ? await new Response(
        new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')),
      ).arrayBuffer()
    : bytes;
  if (record && (await digest(raw)) !== record.jsonSha256) throw Error('Checkpoint checksum failed.');
  return verifyCheckpoint(JSON.parse(new TextDecoder().decode(raw)));
}
function warn(e) {
  $('notice').hidden = !e;
  $('notice').textContent = e?.message || String(e || '');
}
async function loadDisk(id) {
  let disk;
  if (id === 'current') {
    disk = current ?? verifyCheckpoint(JSON.parse(sessionStorage.getItem('disk-transfer') || '{}'));
    current = disk;
  } else {
    const record = study.runs.find((r) => r.id === id);
    if (!record) throw Error('Unknown disk. Select a seed and step cap.');
    const file = await fetchFile('./ensemble/' + record.id + '.json.gz');
    disk = await decode(await file.arrayBuffer(), record);
  }
  disk.snapshot = disk.history.at(-1);
  if (!disk.profiles) {
    await init();
    const { star, years } = disk.snapshot;
    const system = new Solids(disk.rows, years, star, disk.settings.drag, disk.settings.accrete);
    try {
      disk.profiles = [profile(disk.rows, years, star, system.orbital_budget(), [0, 0, 0, 0])];
    } finally {
      system.free();
    }
  }
  return disk;
}
async function navigate(next, id = selected) {
  const token = ++request;
  view = next;
  selected = id;
  warn();
  for (const tab of tabs) tab.setAttribute('aria-pressed', tab.dataset.view === view);
  const single = ['growth', 'profiles', 'budget'].includes(view);
  $('picker').hidden = !single;
  $('timeline').hidden = true;
  $('loading').hidden = false;
  $('json').disabled = $('continue').disabled = true;
  $('settings').textContent = '';
  document.querySelector('article').hidden = true;
  chart = null;
  try {
    if (view === 'drift') {
      drift ??= await (await fetchFile('./drift.json')).json();
      drift.trace ??= await (await fetchFile('./inner-orbit.csv')).text();
    } else {
      study ??= await (await fetchFile('./ensemble/index.json')).json();
    }
    if (token !== request) return;
    if (single) {
      const options = study.runs.map((r) => new Option(r.seed + ' · ' + r.days + ' d', r.id));
      if (current || id === 'current') options.unshift(new Option('Local checkpoint', 'current'));
      $('disk').replaceChildren(...options);
      $('disk').value = id;
      if (loaded !== id) {
        const result = await loadDisk(id);
        if (token !== request) return;
        data = result;
        loaded = id;
      }
      const cfg = data.settings;
      $('settings').textContent =
        (id === 'current' ? diskName() : elapsed(data.snapshot.years)) +
        ' · ' +
        (cfg.solver || 'shared') +
        ' · drag ' +
        (cfg.drag ? 'on' : 'off') +
        ' · accretion ' +
        (cfg.accrete ? 'on' : 'off');
      $('json').disabled = false;
      $('continue').disabled = data.snapshot.years >= 3e6;
    }
    $('loading').hidden = true;
    document.querySelector('article').hidden = false;
    ({ ensemble, growth, profiles, budget: budgets, drift: checks })[view]();
  } catch (e) {
    if (token !== request) return;
    $('loading').hidden = true;
    document.querySelector('article').hidden = true;
    warn(e);
  }
}
$('disk').onchange = () => navigate(view, $('disk').value);
for (const tab of tabs) tab.onclick = () => navigate(tab.dataset.view);
$('json').onclick = () => save(stem() + '.json', JSON.stringify(data), 'application/json');
$('continue').onclick = () => {
  try {
    sessionStorage.setItem('disk-transfer', JSON.stringify(data));
    location.href = './evolution.html?run=current';
  } catch {
    warn(Error('Browser storage is full. Download the checkpoint and open it in Disk evolution.'));
  }
};
$('open').onclick = () => $('local').click();
$('local').onchange = async () => {
  const file = $('local').files[0];
  if (!file) return;
  try {
    current = await decode(await file.arrayBuffer());
    loaded = null;
    try {
      sessionStorage.setItem('disk-transfer', JSON.stringify(current));
    } catch {
      sessionStorage.removeItem('disk-transfer');
    }
    await navigate('growth', 'current');
  } catch (e) {
    warn(Error('Choose a direct disk checkpoint in JSON or gzip format. ' + e.message));
  }
  $('local').value = '';
};
navigate(view);
