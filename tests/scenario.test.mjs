import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import './runs.mjs';
import { disk_state, Solids } from '../dist/lab.js';
import { verifyCheckpoint } from '../dist/study.js';

test('native run agrees with browser dynamics and exports a resumable checkpoint', () => {
  const dir = mkdtempSync(join(tmpdir(), 'accreto-lab-'));
  try {
    const input = join(dir, 'disk.json');
    const checkpoint = join(dir, 'browser.json');
    const native = (years, seed = 2005) =>
      execFileSync(
        'cargo',
        [
          'run',
          '--locked',
          '--quiet',
          '--release',
          '--example',
          'scenario',
          '--',
          dir,
          String(years),
          String(seed),
          '8',
          '--profiles',
        ],
        { stdio: 'pipe' },
      );
    native(1);
    const csv = execFileSync(process.execPath, ['scripts/scenario.mjs', input, checkpoint], {
      encoding: 'utf8',
    });
    assert.equal(csv.split('\n')[1].split(',')[1], '');
    const data = verifyCheckpoint(JSON.parse(readFileSync(checkpoint)));
    assert.equal(data.snapshot.years, 1);
    assert.equal(data.settings.solver, 'hybrid');
    const original = new Solids(disk_state(2005), 0, 0, true, true);
    original.advance_hybrid(1, 8, 100);
    const close = (wasm, rows) => {
      const actual = wasm.rows();
      assert.equal(actual.length, 48030);
      assert.ok(actual.every((x, i) => Math.abs(x - rows[i]) < 1e-9));
    };
    close(original, data.rows);
    original.free();
    assert.throws(() => native(2, 42));
    native(2);
    const next = JSON.parse(readFileSync(input));
    const resumed = new Solids(data.rows, 1, data.snapshot.star, true, true);
    resumed.restore_clock(data.carry);
    resumed.advance_hybrid(2, 8, 100);
    close(resumed, next.rows);
    const state = JSON.parse(readFileSync(join(dir, 'profiles/2.json')));
    assert.deepEqual(state.rows, next.rows);
    assert.deepEqual(state.jumps, next.jumps);
    assert.ok(state.budget.every((x, i) => Math.abs(x - resumed.orbital_budget()[i]) < 1e-7));
    assert.equal(next.steps, data.steps + resumed.steps());
    resumed.free();
    const invalid = structuredClone(data);
    invalid.settings.solver = 'unknown';
    assert.throws(() => verifyCheckpoint(invalid));
    delete data.settings.solver;
    assert.equal(verifyCheckpoint(data).settings.solver, undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
