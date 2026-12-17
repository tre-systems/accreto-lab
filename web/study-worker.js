import init, { Growth, Solids, disk_state } from './lab.js';
import { encounterSearch } from './encounters.js';
import { profile } from './analysis-data.js';
import { metrics, reference } from './study.js';

let stop = false;
const yieldToBrowser = () => new Promise((resolve) => setTimeout(resolve, 0));
self.onmessage = async ({ data }) => {
  if (data.stop) {
    stop = true;
    return;
  }
  let solver;
  try {
    await init();
    const { settings, checkpoint, target } = data;
    const { direct, seed, days, drag, accrete, interval } = settings;
    const previous = checkpoint?.history.at(-1);
    let t = previous?.years ?? 0;
    const initialRows = direct
      ? (checkpoint?.initialRows ?? (t === 0 ? Array.from(disk_state(seed)) : undefined))
      : undefined;
    solver = direct
      ? new Solids(checkpoint?.rows ?? initialRows, t, previous?.star ?? 0, drag, accrete)
      : new Growth(seed);
    if (checkpoint) solver.restore_clock(checkpoint.carry);
    const events = checkpoint?.events ?? [],
      history = checkpoint?.history ?? [];
    const profiles = checkpoint?.profiles ?? [];
    const prefix = profiles.at(-1)?.jumps ?? [0, 0, 0, 0];
    const stride = (target - t) / 80;
    let nextSample = t + stride;
    if (direct) solver.track_transfers();
    const measure = (rows) =>
      profile(
        rows,
        t,
        solver.gain(),
        solver.orbital_budget(),
        solver.transfer_budget().map((x, i) => x + prefix[i]),
      );
    // Sample only at existing step boundaries. Extra output epochs would
    // change the trajectory and prevent bitwise replay of older checkpoints.
    const record = (rows) => {
      if (direct && profiles.at(-1)?.years !== t) profiles.push(measure(rows));
    };
    if (direct) record(solver.rows());
    const search =
      settings.solver === 'hybrid' && direct
        ? await encounterSearch(solver, target, days, settings.search ?? 'auto')
        : null;
    const start = performance.now(),
      epoch = t;
    let refresh = start;
    const publish = (done) => {
      const rows = solver.rows();
      if (done) record(rows);
      const snapshot = metrics(rows, direct, t, solver.gain());
      events.push(...solver.drain());
      const steps = (checkpoint?.steps ?? 0) + (direct ? solver.steps() : Math.round(t / interval));
      if (!history.length || done || reference.some((r) => r.years === t)) {
        if (history.at(-1)?.years !== t) history.push(snapshot);
      }
      postMessage({
        snapshot,
        initialRows,
        profiles: direct
          ? profiles.at(-1)?.years === t
            ? profiles
            : [...profiles, measure(rows)]
          : undefined,
        search: search?.report,
        carry: direct ? solver.clock_error() : 0,
        steps,
        done,
        paused: stop && t < target,
        history,
        rows,
        events,
        rate: (1000 * (t - epoch)) / Math.max(1, performance.now() - start),
      });
    };
    publish(false);
    const goals = reference
      .map((r) => r.years)
      .filter((y) => y > t && y < target)
      .concat(target);
    for (const goal of goals) {
      while (t < goal && !stop) {
        if (search) t = await search.advance(goal);
        else if (direct) t = solver.advance(goal, days, 8);
        else {
          t = Math.min(t + 100 * interval, goal);
          solver.advance(t, interval);
        }
        if (direct && t >= nextSample) {
          record(solver.rows());
          nextSample = t + stride;
        }
        if (performance.now() - refresh > 250 && t < goal) {
          publish(false);
          refresh = performance.now();
        }
        if (search?.report.backend !== 'WebGPU') await yieldToBrowser();
      }
      if (stop || t >= target) break;
      publish(false);
    }
    publish(true);
  } catch (e) {
    postMessage({ error: String(e) });
  } finally {
    solver?.free();
  }
};
