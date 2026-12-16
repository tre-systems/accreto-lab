import init, { System, Adaptive } from './lab.js';
import { simulate } from './model.js';
self.onmessage = async ({ data: { state, settings, factor } }) => {
  try {
    await init();
    postMessage(
      simulate({ System, Adaptive }, state, settings, factor, (progress) => postMessage({ progress })),
    );
  } catch (error) {
    postMessage({ error: String(error) });
  }
};
