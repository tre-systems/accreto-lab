// This worker only sends integer broad-phase boxes across the device boundary.
// Measure the full transfer + dispatch + readback against Rust on the same state.
async function createKernel() {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) throw Error('WebGPU unavailable');
  const device = await adapter.requestDevice();
  const code = await (await fetch('./encounters.wgsl')).text();
  const pipeline = await device.createComputePipelineAsync({
    layout: 'auto',
    compute: { module: device.createShaderModule({ code }), entryPoint: 'main' },
  });
  const buffer = (size, usage) => device.createBuffer({ size, usage });
  const bytes = 4803 * 4;
  const boxes = buffer(bytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
  const masks = buffer(3 * bytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const counts = buffer(8, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
  const read = buffer(3 * bytes, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST);
  const group = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [boxes, masks, counts].map((buffer, binding) => ({ binding, resource: { buffer } })),
  });
  let lost = false;
  device.lost.then(() => {
    lost = true;
  });
  device.onuncapturederror = () => {
    lost = true;
  };
  return async (rects, n) => {
    if (lost) throw Error('WebGPU device lost');
    const packets = rects.length - n;
    if (!packets) return new Uint32Array();
    const size = packets * 12;
    device.queue.writeBuffer(boxes, 0, rects);
    device.queue.writeBuffer(counts, 0, new Uint32Array([n, rects.length]));
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
    pass.dispatchWorkgroups(Math.ceil(packets / 64), 3);
    pass.end();
    encoder.copyBufferToBuffer(masks, 0, read, 0, size);
    device.queue.submit([encoder.finish()]);
    await read.mapAsync(GPUMapMode.READ, 0, size);
    try {
      if (lost) throw Error('WebGPU device lost');
      return new Uint32Array(read.getMappedRange(0, size)).slice();
    } finally {
      read.unmap();
    }
  };
}

export async function encounterSearch(solver, goal, days, preference, create = createKernel) {
  const report = { backend: 'CPU', gpuSteps: 0, checks: 0 };
  const cpu = (end) => solver.advance_hybrid(end, days, 8);
  const runner = { report, advance: cpu };
  if (preference === 'cpu' || (preference === 'auto' && goal - solver.time() < (days * 32) / 365.25))
    return runner;
  try {
    const compute = await create();
    const check = (actual, expected) => {
      if (actual.length !== expected.length || !expected.every((v, k) => actual[k] === v))
        throw Error('Encounter mask mismatch');
      report.checks++;
    };
    const gpu = (end) => compute(solver.encounter_boxes(end, days), solver.core_count());
    const first = gpu(goal);
    solver.prepare_forces();
    check(await first, solver.encounter_masks(goal, days));
    const start = performance.now();
    let truth;
    for (let i = 0; i < 16; i++) truth = solver.encounter_masks(goal, days);
    report.cpuMs = (performance.now() - start) / 16;
    let elapsed = 0;
    for (let i = 0; i < 4; i++) {
      const begin = performance.now();
      const masks = await gpu(goal);
      elapsed += performance.now() - begin;
      check(masks, truth);
    }
    report.gpuMs = elapsed / 4;
    if (preference === 'auto' && report.cpuMs <= report.gpuMs) {
      report.reason = 'CPU faster in local timing';
      return runner;
    }
    report.backend = 'WebGPU';
    let count = 0,
      cores = 0;
    runner.advance = async (end) => {
      let masks;
      try {
        masks = await gpu(end);
        // Check every bit on startup, after removals and periodically in flight.
        if (masks.length !== count || cores !== solver.core_count() || report.gpuSteps % 32 === 0)
          check(masks, solver.encounter_masks(end, days));
        count = masks.length;
        cores = solver.core_count();
      } catch (e) {
        report.backend = 'CPU';
        report.reason = e.message;
        runner.advance = cpu;
        return cpu(end);
      }
      // Never retry a failed physics step as an accelerator error.
      const time = solver.advance_screened(end, days, masks);
      ++report.gpuSteps;
      return time;
    };
  } catch (e) {
    report.reason = e.message;
  }
  return runner;
}
