import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { compare } from './env-compare.mjs';

const cli = fileURLToPath(new URL('./env-compare.mjs', import.meta.url));
const sample = async (name) => JSON.parse(await readFile(new URL(name, import.meta.url), 'utf8'));

test('compares tool versions and distinguishes missing lockfiles', async () => {
  const before = await sample('./example-before.json');
  const after = await sample('./example-after.json');
  after.lockfiles['yarn.lock'] = { bytes: 1, sha256: 'a'.repeat(64) };
  assert.deepEqual(compare(before, after).map(({ label }) => label), ['node', 'npm', 'pnpm', 'yarn.lock']);
  assert.deepEqual(compare(before, before), []);
  assert.throws(() => compare({}, after), /schema version 1/);
});

test('captures and compares reports through the command line', async (t) => {
  const project = await mkdtemp(path.join(tmpdir(), 'env-compare-'));
  t.after(() => rm(project, { force: true, recursive: true }));
  await writeFile(path.join(project, 'package-lock.json'), 'example lockfile');
  const output = path.join(project, 'report.json');
  const captured = spawnSync(process.execPath, [cli, 'capture', '--project', project, '--output', output], { encoding: 'utf8' });
  assert.equal(captured.status, 0, captured.stderr);
  const report = JSON.parse(await readFile(output, 'utf8'));
  assert.equal(report.lockfiles['package-lock.json'].bytes, 16);
  assert.match(report.lockfiles['package-lock.json'].sha256, /^[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(report).includes(project), false);
  const compared = spawnSync(process.execPath, [cli, 'compare', output, output], { encoding: 'utf8' });
  assert.equal(compared.status, 0, compared.stderr);
  assert.match(compared.stdout, /No differences found/);
});
