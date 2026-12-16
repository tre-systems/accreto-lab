import { cpSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

rmSync('dist', { recursive: true, force: true });
cpSync('web', 'dist', { recursive: true });
for (const file of ['lab.js', 'lab_bg.wasm']) cpSync('target/pkg/' + file, 'dist/' + file);
let revision = 'local';
try {
  revision = execFileSync('git', ['rev-parse', '--verify', 'HEAD'], {
    stdio: ['ignore', 'pipe', 'ignore'],
  })
    .toString()
    .trim();
  if (execFileSync('git', ['status', '--porcelain']).length) revision += '-dirty';
} catch {
  /* Builds from a source archive have no Git identity. */
}
writeFileSync('dist/revision.js', 'export default ' + JSON.stringify(revision) + ';\n');
