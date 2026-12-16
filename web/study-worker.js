import init, { Growth, Solids, disk_state } from './lab.js';
import { encounterSearch } from './encounters.js';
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
    solver = direct
      ? new Solids(checkpoint?.rows ?? disk_state(seed), t, previous?.star ?? 0, drag, accrete)
      : new Growth(seed);
    if (checkpoint) solver.restore_clock(checkpoint.carry);
    const events = checkpoint?.events ?? [],
      history = checkpoint?.history ?? [];
    const search =
      settings.solver === 'hybrid' && direct
        ? await encounterSearch(solver, target, days, settings.search ?? 'auto')
        : null;
    const start = performance.now(),
      epoch = t;
    let refresh = start;
    const publish = (done) => {
      const rows = solver.rows();
      const snapshot = metrics(rows, direct, t, solver.gain());
      events.push(...solver.drain());
      const steps = (checkpoint?.steps ?? 0) + (direct ? solver.steps() : Math.round(t / interval));
      if (!history.length || done || reference.some((r) => r.years === t)) {
        if (history.at(-1)?.years !== t) history.push(snapshot);
      }
      postMessage({
        snapshot,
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
