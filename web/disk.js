import init, { initial_disk } from './lab.js';
import { save } from './io.js';
import revision from './revision.js';

const $ = (id) => document.getElementById(id);
const names = [
  'rocky protoplanet',
  'rocky super-planetesimal',
  'icy protoplanet',
  'icy super-planetesimal',
];

function generate() {
  const seed = $('seed').valueAsNumber;
  if (!$('seed').reportValidity()) return;
  const data = initial_disk(seed);
  const canvas = $('diskPlot');
  const ctx = canvas.getContext('2d');
  ctx.setTransform(2, 0, 0, 2, 0, 0);
  ctx.clearRect(0, 0, 520, 215);
  ctx.font = '12px system-ui';
  ctx.fillStyle = '#c5d1dc';
  ctx.fillText('Eccentricity', 5, 13);
  ctx.fillText('Semi-major axis (AU)', 213, 213);
  const x = (a) => 40 + (a - 0.4) * 127;
  let upper = 0.04;
  for (let j = 3; j < data.length; j += 8) upper = Math.max(upper, Math.ceil(data[j] * 100) / 100);
  const y = (e) => 174 - (146 * e) / upper;
  for (let j = 0; j <= 4; j++) {
    const height = y((upper * j) / 4);
    ctx.fillStyle = '#23384a';
    ctx.fillRect(40, height, 458, 1);
    ctx.fillStyle = '#aab9cd';
    ctx.fillText(Number(((upper * j) / 4).toPrecision(3)), 5, height + 3);
  }
  for (const a of [0.4, 1, 2, 2.7, 3, 4]) {
    ctx.fillStyle = '#aab9cd';
    ctx.fillText(a, x(a) - 4, 193);
  }
  ctx.fillStyle = '#8096a8';
  ctx.fillRect(x(2.7), 23, 1, 151);
  ctx.fillText('Snow line', x(2.7) - 22, 13);
  const csv = [
    'revision,seed,source,count_basis,printed_super_total,used_super_total,body_id,class,m_ME,a_AU,e,i_deg,node_deg,argument_deg,mean_anomaly_deg\n',
  ];
  let e2 = 0,
    i2 = 0;
  for (let k = 0; k < data.length; k += 8) {
    const [c, , a, e, i] = data.subarray(k, k + 8);
    e2 += e * e;
    i2 += ((i * Math.PI) / 180) ** 2;
    const small = c % 2 === 1;
    ctx.fillStyle = (c < 2 ? '#ffbc80' : '#7ce2fd') + (small ? '68' : 'ff');
    ctx.beginPath();
    ctx.arc(x(a), y(e), small ? 1 : 3, 0, 2 * Math.PI);
    ctx.fill();
    if (!small) {
      ctx.strokeStyle = '#101821';
      ctx.stroke();
    }
    csv.push(
      [
        revision,
        seed,
        'FoggNelson2005_Table1',
        'zone_counts',
        4278,
        4728,
        k / 8 + 1,
        names[c],
        ...data.subarray(k + 1, k + 8),
      ].join(',') + '\n',
    );
  }
  const n = data.length / 8;
  $('diskStats').textContent =
    'Seed ' +
    seed +
    ' · ' +
    n +
    ' bodies · RMS e ' +
    Math.sqrt(e2 / n).toPrecision(5) +
    ' · RMS i ' +
    Math.sqrt(i2 / n).toPrecision(5) +
    ' rad';
  $('saveDisk').disabled = false;
  $('evolveSeed').href = './evolution.html?seed=' + seed;
  $('evolveSeed').hidden = false;
  $('saveDisk').onclick = () => save('disk-' + seed + '.csv', csv, 'text/csv');
}

export async function previewDisk() {
  await init();
  $('diskPreview').showModal();
  $('seed').oninput = () => {
    $('saveDisk').disabled = true;
    $('evolveSeed').hidden = true;
  };
  $('redraw').onclick = generate;
  generate();
}
