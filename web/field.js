import init, { perturbations } from './lab.js';

async function createGPU() {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) return null;
  const device = await adapter.requestDevice();
  const code = await (await fetch('./field.wgsl')).text();
  const pipeline = await device.createComputePipelineAsync({
    layout: 'auto',
    compute: { module: device.createShaderModule({ code }), entryPoint: 'main' },
  });
  const buffer = (size, usage) => device.createBuffer({ size, usage });
  const params = buffer(16, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
  const positions = buffer(64 * 16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
  const bytes = 1024 * 1024 * 4;
  const output = buffer(bytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const staging = buffer(bytes, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST);
  const group = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [params, positions, output].map((buffer, binding) => ({ binding, resource: { buffer } })),
  });
  return async (rows, w, h, au) => {
    const view = new Uint32Array([w, h, 0, rows.length / 4]);
    new Float32Array(view.buffer)[2] = au;
    device.queue.writeBuffer(params, 0, view);
    device.queue.writeBuffer(positions, 0, new Float32Array(rows));
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
    pass.dispatchWorkgroups(Math.ceil(w / 8), Math.ceil(h / 8));
    pass.end();
    encoder.copyBufferToBuffer(output, 0, staging, 0, w * h * 4);
    device.queue.submit([encoder.finish()]);
    await staging.mapAsync(GPUMapMode.READ, 0, w * h * 4);
    try {
      return new Float32Array(staging.getMappedRange(0, w * h * 4)).slice();
    } finally {
      staging.unmap();
    }
  };
}

function grid(w, h, au, indices) {
  const points = new Float64Array((indices?.length ?? w * h) * 2);
  for (let i = 0; i < points.length / 2; i++) {
    const k = indices?.[i] ?? i;
    points[2 * i] = ((k % w) + 0.5 - w / 2) * au;
    points[2 * i + 1] = (h / 2 - Math.floor(k / w) - 0.5) * au;
  }
  return points;
}

// Check a deterministic 5×5 lattice in every displayed GPU result.
function verify(values, rows, w, h, au) {
  const indices = [];
  for (const f of [0.1, 0.3, 0.5, 0.7, 0.9]) {
    for (const g of [0.1, 0.3, 0.5, 0.7, 0.9]) indices.push(Math.floor(h * f) * w + Math.floor(w * g));
  }
  const truth = perturbations(rows, grid(w, h, au, indices));
  return truth.every(
    (x, k) => Number.isFinite(x) && Math.abs(x - values[indices[k]]) <= 1e-10 + 1e-3 * x,
  );
}

const stops = [
  [8, 16, 29],
  [10, 23, 43],
  [11, 33, 56],
  [12, 44, 65],
  [18, 62, 80],
  [61, 132, 132],
];
function colour(field, w, h) {
  const image = new ImageData(w, h);
  for (let k = 0; k < field.length; k++) {
    const v = field[k];
    if (!(v > 0 && Number.isFinite(v))) continue;
    const x = Math.min(4.9999, Math.max(0, Math.log10(v) + 6));
    const i = Math.floor(x),
      u = x - i;
    // Isolines every half decade, with contrast reduced around the planets.
    const near = Math.abs(x * 2 - Math.round(x * 2));
    const line = x > 0 && x < 4.99 ? Math.max(0, 1 - near * 40) * 14 : 0;
    for (let c = 0; c < 3; c++)
      image.data[4 * k + c] = (1 - u) * stops[i][c] + u * stops[i + 1][c] + line;
    image.data[4 * k + 3] = 255;
  }
  return image;
}

export async function createField() {
  await init();
  let compute = await createGPU().catch(() => null);
  let failed = false;
  return async (bodies, width, height, scale) => {
    const [star, ...planets] = bodies.map((b) => b.row);
    const rows = planets.flatMap((p) => [
      p[1] - star[1],
      p[2] - star[2],
      p[3] - star[3],
      p[0] / star[0],
    ]);
    const down = Math.max(1, Math.max(width, height) / (compute ? 960 : 380));
    const w = 2 * Math.ceil(width / down / 2),
      h = 2 * Math.ceil(height / down / 2);
    const au = width / w / scale;
    let values;
    if (compute) {
      try {
        values = await compute(rows, w, h, au);
        if (!verify(values, rows, w, h, au)) throw new Error('Field disagrees with f64 reference');
      } catch {
        failed = true;
        compute = null;
      }
    }
    if (!compute) values = perturbations(rows, grid(w, h, au));
    return {
      image: colour(values, w, h),
      values,
      w,
      h,
      au,
      backend: compute ? 'WebGPU · f32' : failed ? 'GPU check failed · CPU f64' : 'CPU · f64',
    };
  };
}
