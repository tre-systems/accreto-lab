import { schema, importState } from './model.js';
import revision from './revision.js';

export function save(filename, data, type) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob(Array.isArray(data) ? data : [data], { type }));
  link.download = 'accreto-lab-' + filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

export function saveState(run, index) {
  const { state, settings, summary, frames, fine } = run;
  const frame = frames[index];
  const result = {
    schema,
    revision,
    units: 'AU, solar mass, year (G=4π²)',
    frame: 'inertial XYZ, initially barycentric',
    method:
      settings.solver === 'adaptive' ? 'Bulirsch–Stoer, f64' : 'Yoshida 4, Newtonian point masses, f64',
    state: frame
      ? { ...state, epoch: state.epoch + frame.time, rows: frame.bodies.map((b) => b.row) }
      : state,
    settings: { ...settings, compare: Boolean(fine) },
    summary,
  };
  if (frame) {
    result.checkpoint = { step: frame.step, time: frame.time, parent: state };
  }
  save(
    (frame ? 'checkpoint' : 'experiment') + '.json',
    JSON.stringify(result, null, 2),
    'application/json',
  );
}

export function saveSeries({ frames, fine, state, settings }) {
  const csv = [
    'revision,resolution,dt_yr,step,epoch_yr,run_yr,body,m_Msun,x_au,y_au,z_au,vx_au_yr,vy_au_yr,vz_au_yr,a_au,e,i_deg,E,Lx,Ly,Lz,dE_absE0,dL_normL0,source,seed,profile,disk_Myr,source_orbital_yr,minimum_ME,omitted_ME,integrator,step_cap_yr,tolerance,radius_AU,stop_AU,force,work,angular_impulse_x,angular_impulse_y,angular_impulse_z,closest,stop\n',
  ];
  const s = state.source;
  const quote = (x) =>
    '"' +
    String(x)
      .replace(/^[\s=+@-]+/, '')
      .replaceAll('"', '""') +
    '"';
  for (const series of [frames, fine]) {
    if (!series) continue;
    for (const f of series) {
      const rows = f.bodies.map(({ row, a, e, i }, id) =>
        [
          revision,
          series === frames ? 'base' : 'refined',
          settings.solver === 'adaptive' ? '' : settings.h / (series === frames ? 1 : 2),
          f.step,
          state.epoch + f.time,
          f.time,
          quote(state.names[id]),
          ...row,
          ...(id ? [a, e, i] : ['', '', '']),
          f.energy,
          ...f.angular,
          f.dE,
          f.dL,
          s.kind,
          s.seed,
          quote(s.profile ?? ''),
          s.age_myr,
          s.orbital_years,
          s.minimumME,
          s.omittedME,
          settings.solver,
          settings.h / (series === frames ? 1 : 2),
          settings.solver === 'adaptive' ? settings.tolerance / (series === frames ? 1 : 10) : '',
          state.radii?.[id] ?? 0,
          settings.stopAU,
          quote(settings.force),
          f.work,
          ...f.impulse,
          f.closest ? 1 : 0,
          f.stop,
        ].join(','),
      );
      csv.push(rows.join('\n') + '\n');
    }
  }
  save('series.csv', csv, 'text/csv');
}

export function saveGrid({ w, h, au, values, backend }, epoch) {
  const lines = ['epoch_yr,x_au,y_au,perturbation_ratio,backend\n'];
  for (let j = 0; j < h; j++) {
    const y = (h / 2 - j - 0.5) * au;
    let line = '';
    for (let i = 0; i < w; i++) {
      const value = values[j * w + i];
      line +=
        [epoch, (i + 0.5 - w / 2) * au, y, Number.isFinite(value) ? value : '', backend].join(',') +
        '\n';
    }
    lines.push(line);
  }
  save('field.csv', lines, 'text/csv');
}

export async function readFile(file, choose, load) {
  if (file.size > 10 * 1024 ** 2) throw new Error('Select a JSON file under 10 MiB.');
  const data = JSON.parse(await file.text());
  if (Array.isArray(data)) {
    if (!data.length || data.length > 100) throw new Error('Choose an archive with 1–100 states.');
    choose(data.map(importState));
  } else load(importState(data), data.settings);
}
