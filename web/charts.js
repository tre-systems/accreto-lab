// A self-contained figure. The SVG saved for print uses the same data,
// limits and ticks as the screen view, with a high-contrast ink palette.
const screen = ['#70e3cc', '#ffb87a', '#b5a6ff', '#86c6ff'];
const print = ['#007c70', '#ad4800', '#6240ae', '#135a96'];

function scale(values, bounds, count) {
  const min = bounds?.[0] ?? Math.min(...values);
  const max = bounds?.[1] ?? Math.max(...values);
  const range = max === min ? Math.abs(min) * 0.1 || 1 : Math.max(max - min, Math.abs(min) * 1e-6);
  const unit = 10 ** Math.floor(Math.log10(range / count));
  const step = unit * [1, 2, 2.5, 5, 10].find((s) => s * unit >= range / count);
  const lo = bounds?.[0] ?? Math.floor((min - (max === min ? range / 2 : 0)) / step) * step;
  const hi =
    max === lo
      ? lo + range
      : (bounds?.[1] ?? Math.ceil((max + (max === min ? range / 2 : 0)) / step) * step);
  const ticks = [];
  for (let i = Math.ceil(lo / step - 1e-8); i * step <= hi + step * 1e-8; i++)
    ticks.push(+(step * i).toPrecision(12));
  return { coordinate: (x) => (x - lo) / (hi - lo), ticks };
}

function label(v) {
  return v && (Math.abs(v) < 1e-3 || Math.abs(v) >= 1e7)
    ? v.toExponential(2)
    : String(+v.toPrecision(8));
}

export function figure({ title, source, x, y, series, xlim, ylim, xticks }, width, paper = false) {
  const ink = paper ? '#152533' : '#d1deea';
  const grid = paper ? '#d8e0e6' : '#283542';
  const palette = paper ? print : screen;
  const compact = width < 600;
  const left = 85,
    right = 34,
    bottom = 55;
  const size = compact ? 12 : 14;
  const w = width - left - right;
  const height = compact ? 228 : 265;
  let lx = left,
    ly = paper ? 76 : 24;
  const styles = series.map((s, i) => {
    const len = 49 + size * 0.59 * s.name.length;
    if (lx > left && lx + len > width - right) {
      ly += 23;
      lx = left;
    }
    const style = { lx, ly, color: s.guide ? ink : palette[i % palette.length] };
    lx += len;
    return style;
  });
  const top = ly + 26;
  const h = top + height + bottom;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const set = (el, attrs) => {
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  };
  set(svg, {
    viewBox: [0, 0, width, h].join(' '),
    width,
    height: h,
    role: 'img',
    'aria-label': title + ' · ' + source,
    'font-family': 'Arial, sans-serif',
    'font-size': size,
    fill: ink,
  });
  function draw(name, attrs, content, parent = svg) {
    const e = document.createElementNS(svg.namespaceURI, name);
    set(e, attrs);
    if (content !== undefined) e.textContent = content;
    parent.append(e);
    return e;
  }
  function text(x, y, str, anchor = 'middle', attrs = {}) {
    draw('text', { x, y, 'text-anchor': anchor, ...attrs }, str);
  }
  if (paper) {
    draw('rect', { width, height: h, fill: 'white' });
    text(left, 24, title, 'start', { 'font-size': 18, 'font-weight': 'bold' });
    text(left, 46, source, 'start', { 'font-size': 14 });
  }
  const points = series.flatMap((s) => s.values);
  const xs = scale(
    points.map((p) => p[0]),
    xlim,
    compact ? 4 : 8,
  );
  const ys = scale(
    points.map((p) => p[1]),
    ylim,
    6,
  );
  const px = (x) => left + xs.coordinate(x) * w;
  const py = (y) => top + height * (1 - ys.coordinate(y));
  const ticks = xticks ?? xs.ticks;
  const stride = Math.max(1, Math.ceil((ticks.length * 40) / w));
  for (const [i, v] of ticks.entries()) {
    if (i % stride) continue;
    draw('line', { x1: px(v), x2: px(v), y1: top, y2: top + height, stroke: grid });
    text(px(v), top + height + 20, label(v));
  }
  for (const v of ys.ticks) {
    draw('line', {
      x1: left,
      x2: left + w,
      y1: py(v),
      y2: py(v),
      stroke: v === 0 ? ink : grid,
      'stroke-opacity': v === 0 ? 0.6 : 1,
    });
    text(left - 8, py(v) + 4, label(v), 'end');
  }
  draw('path', { d: 'M' + left + ' ' + top + 'v' + height + 'h' + w, fill: 'none', stroke: ink });
  text(left + w / 2, h - 8, x);
  const centre = top + height / 2;
  text(14, centre, y, 'middle', { transform: 'rotate(-90 14 ' + centre + ')' });
  series.forEach(({ values, name, mode, guide }, i) => {
    const { lx, ly, color } = styles[i];
    const dash = guide ? '7 5' : i === 1 ? '8 3' : i === 2 ? '3 3' : 'none';
    function marker(x, y) {
      if (i === 1) return draw('rect', { x: x - 4, y: y - 4, width: 8, height: 8, fill: color });
      if (i === 2) return draw('path', { d: 'M' + x + ' ' + (y - 6) + 'l5 10h-10Z', fill: color });
      return draw('circle', { cx: x, cy: y, r: 4.7, fill: color });
    }
    if (mode === 'points') marker(lx + 11, ly - 4);
    else
      draw('line', {
        x1: lx,
        x2: lx + 22,
        y1: ly - 4,
        y2: ly - 4,
        stroke: color,
        'stroke-width': 2.5,
        'stroke-dasharray': dash,
      });
    text(lx + 30, ly, name, 'start');
    if (mode === 'points' || values.length === 1) {
      for (const [a, b, label] of values)
        draw('title', {}, name + ' · ' + (label ?? a) + ' · ' + b, marker(px(a), py(b)));
      return;
    }
    const path = values
      .map(([a, b], j) =>
        !j
          ? 'M' + px(a) + ' ' + py(b)
          : mode === 'step'
            ? 'H' + px(a) + 'V' + py(b)
            : 'L' + px(a) + ' ' + py(b),
      )
      .join('');
    draw('path', {
      d: path,
      stroke: color,
      fill: 'none',
      'stroke-width': 2.2,
      'stroke-dasharray': dash,
      'stroke-linejoin': 'round',
    });
  });
  return svg;
}
