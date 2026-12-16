import { TAU } from './model.js';

export const palette = ['#7ce2fd', '#f7b372', '#be9aff', '#f7a2c1', '#6ee4a7', '#eee582'];
export const color = (i) => palette[(i - 1) % palette.length];
const mono = '11px ui-monospace, Menlo, monospace';
const norm = (v) => Math.hypot(...v);
const unit = (v) => v.map((x) => x / norm(v));
const cross = ([a, b, c], [x, y, z]) => [b * z - c * y, c * x - a * z, a * y - b * x];

function canvasContext(canvas) {
  const { width: w, height: h } = canvas.getBoundingClientRect();
  const density = window.devicePixelRatio || 1;
  const width = Math.round(w * density),
    height = Math.round(h * density);
  if (width !== canvas.width || height !== canvas.height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(density, 0, 0, density, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.font = mono;
  return { ctx, w, h };
}

function stroke(ctx, coords, colour, width = 1) {
  ctx.beginPath();
  for (let i = 0; i < coords.length; i += 2) ctx.lineTo(coords[i], coords[i + 1]);
  ctx.strokeStyle = colour;
  ctx.lineWidth = width;
  ctx.stroke();
}

function dot(ctx, x, y, r, colour) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = colour;
  ctx.fill();
}

function gridStep(length) {
  const power = 10 ** Math.floor(Math.log10(length));
  return [1, 2, 5, 10].find((v) => v * power >= length) * power;
}

function grid(ctx, w, h, scale) {
  const step = gridStep(52 / scale);
  const pixels = step * scale;
  ctx.fillStyle = '#adc7d4ba';
  ctx.textAlign = 'center';
  for (let j = 0; j * pixels < Math.max(w, h) / 2; j++) {
    for (const sign of j ? [-1, 1] : [1]) {
      const x = w / 2 + sign * j * pixels,
        y = h / 2 - sign * j * pixels;
      const line = j ? '#bcdff414' : '#c3edff35';
      stroke(ctx, [x, 0, x, h], line);
      stroke(ctx, [0, y, w, y], line);
      if (j && x > 35 && x < w - 28) ctx.fillText(Number((sign * j * step).toPrecision(3)), x, h - 44);
      if (j && y > 60 && y < h - 64) ctx.fillText(Number((sign * j * step).toPrecision(3)), 23, y + 4);
    }
  }
}

// Osculating ellipse from the eccentricity vector and orbital normal in 3D.
function orbit(ctx, body, host, scale, colour, selected) {
  const { row, a, e } = body;
  if (!(a > 0 && e < 1)) return;
  const rel = row.map((x, k) => x - host[k]);
  const r = rel.slice(1, 4),
    v = rel.slice(4),
    l = cross(r, v),
    radial = unit(r);
  const mu = TAU * TAU * (host[0] + row[0]);
  const major = e < 1e-10 ? radial : unit(cross(v, l).map((x, i) => x / mu - radial[i]));
  const minor = unit(cross(l, major));
  const b = Math.sqrt(1 - e * e);
  const point = (theta) => {
    const x = (Math.cos(theta) - e) * a * scale;
    const y = b * Math.sin(theta) * a * scale;
    return [major[0] * x + minor[0] * y, -major[1] * x - minor[1] * y];
  };
  ctx.beginPath();
  for (let i = 0; i <= 360; i++) ctx.lineTo(...point((i * TAU) / 360));
  ctx.closePath();
  ctx.strokeStyle = colour + (selected ? 'e6' : 'b8');
  ctx.lineWidth = selected ? 1.65 : 1.2;
  ctx.stroke();
  const axis = (vec) => r.reduce((sum, x, k) => sum + x * vec[k], 0);
  const phase = Math.atan2(axis(minor) / b, axis(major) + a * e);
  for (let k = 0; k < 50; k++) {
    ctx.globalAlpha = 0.85 * (1 - k / 50);
    stroke(ctx, [...point(phase - k / 65), ...point(phase - (k + 1) / 65)], colour, 2.75);
  }
  ctx.globalAlpha = 1;
}

export function drawOrbits(canvas, frame, names, selected, radius) {
  const { ctx, w, h } = canvasContext(canvas);
  const scale = Math.min(w - 68, h - 100) / (2 * radius);
  grid(ctx, w, h, scale);
  const [{ row: host }, ...planets] = frame.bodies;
  ctx.save();
  ctx.translate(w / 2, h / 2);
  planets.forEach((p, i) => orbit(ctx, p, host, scale, color(i + 1), i + 1 === selected));
  const glow = ctx.createRadialGradient(0, 0, 1, 0, 0, 39);
  glow.addColorStop(0, '#ffc45ea6');
  glow.addColorStop(0.35, '#f7b34427');
  glow.addColorStop(1, '#ff983200');
  dot(ctx, 0, 0, 39, glow);
  dot(ctx, 0, 0, 7, '#ffce71');
  dot(ctx, 0, 0, 5.7, '#ffecb3');
  ctx.restore();
  const hits = [];
  planets.forEach(({ row }, i) => {
    const x = w / 2 + (row[1] - host[1]) * scale,
      y = h / 2 - (row[2] - host[2]) * scale,
      c = color(i + 1);
    hits.push({ x, y, id: i + 1 });
    const r = Math.min(7, Math.max(3, 4.5 + Math.log10(row[0] / 3e-6) * 1.1));
    dot(ctx, x, y, r + 3, '#071220bd');
    dot(ctx, x, y, r, c);
    if (i + 1 === selected) {
      ctx.beginPath();
      ctx.arc(x, y, r + 6, 0, TAU);
      ctx.strokeStyle = c + 'bf';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    if (i + 1 === selected || planets.length <= 5) {
      const label = names[i + 1];
      ctx.save();
      ctx.font = '550 12px system-ui';
      ctx.shadowColor = '#03111e';
      ctx.shadowBlur = 5;
      ctx.fillStyle = c;
      const left = x + ctx.measureText(label).width + 25 > w;
      ctx.textAlign = left ? 'right' : 'left';
      ctx.fillText(label, x + (left ? -1 : 1) * (r + 10), y - 10, 120);
      ctx.restore();
    }
  });
  return { hits, w, h, scale };
}

export function plot(canvas, frames, fine, index, getter, colour) {
  const { ctx, w, h } = canvasContext(canvas);
  const values = frames.map(getter);
  fine = fine?.filter((f) => f.time <= frames.at(-1).time);
  const other = fine?.map(getter) ?? [];
  let low = Math.min(...values, ...other),
    high = Math.max(...values, ...other);
  const pad = (high - low) * 0.09 || Math.max(Math.abs(high) * 1e-6, 1e-12);
  low = canvas.id === 'history' && low >= 0 ? Math.max(0, low - pad) : low - pad;
  high += pad;
  const label = (y) =>
    Math.abs(y) < 0.001 || Math.abs(y) > 1e4
      ? y.toExponential(1)
      : y.toFixed(Math.max(1, Math.min(9, 1 - Math.floor(Math.log10(high - low)))));
  const labels = [low, (low + high) / 2, high].map(label);
  const left = Math.max(...labels.map((s) => ctx.measureText(s).width)) + 6;
  const right = w - 5,
    bottom = h - 23;
  const end = frames.at(-1).time;
  const x = (t) => left + ((right - left) * t) / end,
    y = (v) => bottom - ((bottom - 9) * (v - low)) / (high - low);
  ctx.fillStyle = '#9babbc';
  ctx.textAlign = 'right';
  labels.forEach((s, i) => {
    const yy = y(low + ((high - low) * i) / 2);
    ctx.fillText(s, left - 6, yy + 3.5);
    stroke(ctx, [left, yy, right, yy], '#2b3949');
  });
  for (const f of [0, 0.5, 1]) {
    ctx.textAlign = f === 0 ? 'left' : f === 1 ? 'right' : 'center';
    ctx.fillText(Number((f * end).toPrecision(4)) + (f === 1 ? ' yr' : ''), x(f * end), h - 5);
  }
  function line(data, samples, strokeStyle) {
    ctx.beginPath();
    data.forEach((value, i) => ctx.lineTo(x(samples[i].time), y(value)));
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = 1.25;
    ctx.stroke();
  }
  line(values, frames, colour);
  if (fine) {
    ctx.setLineDash([4, 4]);
    line(other, fine, '#f6bb77');
    ctx.setLineDash([]);
  }
  const closest = frames.find((f) => f.closest);
  if (closest) {
    ctx.setLineDash([2, 2]);
    stroke(ctx, [x(closest.time), 8, x(closest.time), bottom], '#acbfda');
    ctx.setLineDash([]);
  }
  const cursor = x(frames[index].time);
  stroke(ctx, [cursor, 8, cursor, bottom], '#f0f6ff77');
  dot(ctx, cursor, y(values[index]), 3, colour);
  return (fraction) => Math.min(1, Math.max(0, (fraction * w - left) / (right - left)));
}

export function separation(frame, { i, j }) {
  const a = frame.bodies[i].row,
    b = frame.bodies[j].row;
  return Math.hypot(b[1] - a[1], b[2] - a[2], b[3] - a[3]);
}

// Translating, non-rotating frame. Plot only simulated positions. The two
// markers use physical radii when supplied, with a cross at each centre.
export function drawPassage(canvas, run, index, event, radius) {
  const { ctx, w, h } = canvasContext(canvas);
  const { i, j } = event;
  const { frames, state } = run;
  const scale = Math.min(w - 80, h - 100) / (2 * radius);
  grid(ctx, w, h, scale);
  const position = (frame) => {
    const a = frame.bodies[i].row,
      b = frame.bodies[j].row;
    return [w / 2 + scale * (b[1] - a[1]), h / 2 - scale * (b[2] - a[2])];
  };
  const c = i === 0 ? '#ffce71' : color(i);
  const d = color(j);
  const boundary = Math.max(run.settings.stopAU, (state.radii?.[i] ?? 0) + (state.radii?.[j] ?? 0));
  if (boundary) {
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, boundary * scale, 0, TAU);
    ctx.strokeStyle = '#f2bf82';
    ctx.setLineDash([4, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  for (const f of frames) {
    if (separation(f, event) > radius * 2.5) continue;
    const [x, y] = position(f);
    dot(ctx, x, y, 1.8, d + 'a6');
  }
  const [u, v] = position(frames[index]);
  const length = Math.hypot(u - w / 2, v - h / 2);
  if (length > 0) stroke(ctx, [w / 2, h / 2, u, v], '#d6e6ff77');
  for (const [x, y, id, colour] of [
    [w / 2, h / 2, i, c],
    [u, v, j, d],
  ]) {
    const r = (state.radii?.[id] ?? 0) * scale;
    if (r > 0) {
      dot(ctx, x, y, r, colour + '3a');
      ctx.strokeStyle = colour;
      ctx.stroke();
    }
    stroke(ctx, [x - 4, y, x + 4, y], colour, 1.6);
    stroke(ctx, [x, y - 4, x, y + 4], colour, 1.6);
    ctx.font = 'bold 12px system-ui';
    ctx.fillStyle = colour;
    ctx.textAlign = 'center';
    ctx.fillText(state.names[id], x, y - Math.max(12, r + 7), 105);
  }
  ctx.fillStyle = '#b9cee2';
  ctx.font = mono;
  ctx.textAlign = 'center';
  ctx.fillText('3D distance  ' + separation(frames[index], event).toPrecision(6) + ' AU', w / 2, h - 16);
  return { hits: [], w, h, scale };
}
