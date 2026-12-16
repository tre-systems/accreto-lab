import init, { System } from './lab.js';
import { integrate } from './model.js';

self.onmessage = async ({ data: { state, settings, factor } }) => {
  try {
    await init();
    const frames = integrate(System, state, settings, factor, (progress) => postMessage({ progress }));
    postMessage({ frames });
  } catch (error) {
    postMessage({ error: String(error) });
  }
};
