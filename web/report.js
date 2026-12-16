const $ = (id) => document.getElementById(id);
const fmt = (x, digits = 6) => String(Number(x.toPrecision(digits)));
const exp = (x) => x.toExponential(2).replace('e-', 'e−');

function metric(label, value, body = 'metrics') {
  const dt = document.createElement('dt'),
    dd = document.createElement('dd');
  dt.textContent = label;
  dd.textContent = value;
  $(body).append(dt, dd);
}

export function experimentPlan() {
  return {
    solver: $('solver').value,
    stopAU: $('solver').value === 'adaptive' ? $('stopAU').valueAsNumber : 0,
    tolerance: Number($('tolerance').value),
    drive: $('solver').value === 'adaptive' && $('drive').checked,
  };
}

export function options() {
  const { solver, drive } = experimentPlan();
  const adaptive = solver === 'adaptive';
  $('accuracy').hidden = !adaptive;
  $('stopAU').disabled = !adaptive;
  $('migrationOptions').hidden =
    !adaptive || (!drive && $('migrationOptions').dataset.available !== 'yes');
  $('fullPath').hidden = !drive || $('preset').value !== 'migration';
  $('compareText').textContent = adaptive ? 'Compare finer solution' : 'Compare at half timestep';
  $('resLabel').textContent = adaptive ? 'Min steps / orbit' : 'Steps / orbit';
  $('solverHint').textContent = adaptive
    ? 'Shrinks steps during encounters. Stops at contact.'
    : 'For well-separated orbits. Ignores radii.';
}

export function restore(settings, compare) {
  $('solver').value = settings.solver ?? 'fixed';
  $('stopAU').value = settings.stopAU ?? 0;
  $('years').value = settings.years;
  $('resolution').value = settings.resolution;
  $('drive').checked = Boolean(settings.drive);
  $('refine').checked = compare;
  const tol = String(settings.tolerance ?? 1e-11);
  if (![...$('tolerance').options].some((o) => o.value === tol))
    $('tolerance').add(new Option(tol, tol));
  $('tolerance').value = tol;
  options();
  $('pending').hidden = true;
}

export function describe(run) {
  const { state, frames, settings, fine, summary, stats, refined } = run;
  const { drive, h, period, stride } = settings;
  const { closest, stop } = stats;
  const end = frames.at(-1),
    years = end.time;
  const pair = (e) => state.names[e.i] + ' / ' + state.names[e.j];
  const method = closest ? 'Adaptive' : 'Yoshida 4';
  $('title').textContent = state.name;
  $('sourceTag').textContent = state.epoch
    ? 'Checkpoint'
    : state.source.kind === 'accreto'
      ? 'Gas cutoff'
      : drive
        ? 'Migration control'
        : 'Synthetic';
  $('planet').replaceChildren(...state.names.slice(1).map((name, j) => new Option(name, j + 1)));
  $('scrub').max = frames.length - 1;
  $('pairOption').hidden = !closest;
  $('quantity').value = drive ? 'a' : closest ? 'pair' : 'e';
  $('speed').value =
    years < 0.6
      ? '0.01'
      : years <= 100
        ? '1'
        : years <= 2000
          ? '100'
          : years <= 20000
            ? '1000'
            : '10000';
  const samplesPerOrbit = period / (h * stride);
  $('sampling').hidden = samplesPerOrbit >= 12;
  $('sampling').textContent =
    'Sparse playback · ' +
    fmt(samplesPerOrbit, 3) +
    ' samples per shortest initial orbit. Apparent motion can alias.';
  $('step').textContent =
    method +
    ' · ' +
    stats.steps.toLocaleString('en-GB') +
    ' base steps · ' +
    frames.length.toLocaleString('en-GB') +
    ' samples · ' +
    (closest ? 'step cap ' : 'Δt = ') +
    fmt(h) +
    ' yr';
  $('energyLabel').textContent = drive
    ? 'Energy residual   (ΔE − W) / |E₀|'
    : 'Relative energy error   ΔE / |E₀|';
  $('metrics').replaceChildren();
  $('details').replaceChildren();
  metric('Integrated time', fmt(years, 9) + ' yr');
  metric(drive ? 'Peak energy residual' : 'Peak |ΔE| / |E₀|', exp(summary.energy));
  metric(drive ? 'Peak |ΔL| residual' : 'Peak |ΔL| / |L₀|', exp(summary.angular));
  if (fine)
    metric(
      closest ? 'Peak |Δr| vs finer' : 'Peak |Δr| at h vs h/2',
      summary.position === null ? 'No shared times' : exp(summary.position) + ' AU',
    );
  $('fineLegend').hidden = !fine;
  $('fineLegend').textContent = closest ? 'Finer solution' : 'Half step';
  $('report').hidden = $('result').hidden = !closest;
  if (!closest) return;

  const endpoint = stop?.kind === 'migration endpoint';
  const control = state.source.elements?.reference || state.source.elements?.typeIIControl;
  const encounter = stop && !endpoint ? stop : closest;
  $('inspect').hidden = drive && state.rows.length === 2;
  $('disk').hidden = !drive && !control;
  $('outcome').textContent =
    stop && !endpoint
      ? (stop.kind === 'contact' ? 'First contact' : 'Separation limit') +
        ' · ' +
        pair(stop) +
        ' at ' +
        fmt(stop.time, 10) +
        ' yr'
      : drive
        ? state.names[1] + ' · ' + fmt(frames[0].bodies[1].a) + ' → ' + fmt(end.bodies[1].a) + ' AU'
        : 'Closest approach · ' + pair(closest) + ' at ' + fmt(closest.time, 10) + ' yr';
  const distance =
    fmt(encounter.distance, 8) + ' AU apart · ' + fmt(encounter.speed) + ' AU/yr relative speed. ';
  $('interpret').textContent =
    stop && !endpoint
      ? distance + 'Integration stopped before any collision response.'
      : drive
        ? (endpoint ? 'Reached the 0.1 AU endpoint. ' : '') +
          'Fogg–Nelson (2005), Eq. 6 · ' +
          (state.rows.length === 2 ? 'isolated giant' : 'reduced system') +
          '. No planetesimal disk, gas drag or accretion.'
        : distance +
          (state.radii?.[encounter.i] || state.radii?.[encounter.j]
            ? 'No surface contact detected.'
            : 'Point masses. No physical radii supplied.');
  if (!drive && control) $('interpret').textContent += ' Gravity only. Type II force off.';
  if (drive && state.rows.length === 2 && !stop)
    $('interpret').textContent += ' Stops at a = 0.1 AU or the requested duration.';
  $('result').classList.toggle('halt', Boolean(stop && !endpoint));
  metric('Requested duration', fmt(settings.years) + ' yr', 'details');
  metric('Local tolerance', exp(stats.tolerance), 'details');
  metric('Smallest step', exp(stats.minStep) + ' yr', 'details');
  metric('Rejected steps', stats.rejected, 'details');
  metric('Closest pair', pair(closest), 'details');
  metric('Minimum 3D separation', fmt(closest.distance, 9) + ' AU', 'details');
  metric('Time of minimum', fmt(closest.time, 10) + ' yr', 'details');
  if (drive) metric('Work / |E₀|', fmt(end.work / Math.abs(frames[0].energy)), 'details');
  if (refined) {
    metric('Finer steps', refined.steps, 'details');
    metric('Finer minimum', fmt(refined.closest.distance, 9) + ' AU', 'details');
    if (refined.stop) metric('Finer stop', fmt(refined.stop.time, 10) + ' yr', 'details');
    const delta = summary.eventDifference;
    if (delta.matched) {
      metric(stop ? 'Stop time difference' : 'Time of minimum |Δt|', exp(delta.time) + ' yr', 'details');
      if (!endpoint) {
        metric('Separation difference', exp(delta.distance) + ' AU', 'details');
        metric('Speed difference', exp(delta.speed) + ' AU/yr', 'details');
      }
    } else {
      metric('Finer event', pair(refined.stop ?? refined.closest), 'details');
    }
  }
  $('comparison').textContent = refined
    ? 'The finer run halves the step cap and tightens the local tolerance tenfold. Position differences use common sample times.'
    : 'Enable comparison to test sensitivity to step size and tolerance.';
}
