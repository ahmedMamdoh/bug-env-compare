import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, realpathSync } from 'node:fs';
import { lstat, readFile, stat, writeFile } from 'node:fs/promises';
import { arch, platform, release, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';

const run = promisify(execFile);
const versionPattern = /\d+\.\d+(?:\.\d+)?(?:[-+][\da-z.-]+)?/i;
const versionCommands = {
  npm: ['npm', '--version'],
  pnpm: ['pnpm', '--version'],
  yarn: ['yarn', '--version'],
  bun: ['bun', '--version'],
  python: [process.platform === 'win32' ? 'python' : 'python3', '--version'],
  uv: ['uv', '--version'],
  go: ['go', 'version'],
  git: ['git', '--version']
};
const locks = [
  'package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb',
  'uv.lock', 'poetry.lock', 'Pipfile.lock', 'go.sum', 'Cargo.lock'
];
const tools = ['node', ...Object.keys(versionCommands)];
const systemFields = ['platform', 'architecture', 'release'];

const usage = `Usage: node env-compare.mjs <command> [options]

  capture [--project DIR] [--output FILE]  Save an environment report (default: stdout).
  compare BEFORE.json AFTER.json           Print the differences between two reports.
  --help                                  Show this help.
`;

async function readVersion(command, args) {
  const windowsCommand = process.platform === 'win32';
  try {
    const { stdout, stderr } = await run(
      windowsCommand ? 'cmd.exe' : command,
      windowsCommand ? ['/d', '/s', '/c', [command, ...args].join(' ')] : args,
      {
        cwd: tmpdir(),
        windowsHide: true,
        timeout: 1500,
        maxBuffer: 16_384,
        env: {
          ...process.env,
          COREPACK_ENABLE_NETWORK: '0',
          COREPACK_ENABLE_AUTO_PIN: '0',
          COREPACK_ENABLE_DOWNLOAD_PROMPT: '0',
          GOTOOLCHAIN: 'local'
        }
      }
    );
    return versionPattern.exec(`${stdout}\n${stderr}`)?.[0] ?? null;
  } catch {
    return null;
  }
}

async function fingerprint(file) {
  try {
    if (!(await lstat(file)).isFile()) return;
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  const hash = createHash('sha256');
  let bytes = 0;
  for await (const chunk of createReadStream(file)) {
    bytes += chunk.length;
    hash.update(chunk);
  }
  return { bytes, sha256: hash.digest('hex') };
}

export async function capture(project) {
  if (!(await stat(project)).isDirectory()) throw new Error('The project path must be a directory.');
  const versions = await Promise.all(Object.entries(versionCommands).map(async ([tool, [command, ...args]]) =>
    [tool, await readVersion(command, args)]));
  const lockfiles = await Promise.all(locks.map(async (name) => [name, await fingerprint(path.join(project, name))]));
  return {
    schemaVersion: 1,
    system: { platform: platform(), architecture: arch(), release: release() },
    tools: { node: process.versions.node, ...Object.fromEntries(versions) },
    lockfiles: Object.fromEntries(lockfiles.filter(([, info]) => info))
  };
}

function validReport(report) {
  const object = (item) => Boolean(item) && typeof item === 'object' && !Array.isArray(item);
  return report?.schemaVersion === 1 && object(report.system) && object(report.tools) && object(report.lockfiles)
    && systemFields.every((field) => typeof report.system[field] === 'string')
    && tools.every((tool) => report.tools[tool] === null || typeof report.tools[tool] === 'string')
    && Object.values(report.lockfiles).every((file) =>
      object(file) && Number.isSafeInteger(file.bytes) && file.bytes >= 0 && /^[0-9a-f]{64}$/.test(file.sha256));
}

export function compare(before, after) {
  if (!validReport(before) || !validReport(after)) throw new Error('Expected two schema version 1 environment reports.');
  const changes = [];
  function add(label, left, right) {
    if (left !== right) changes.push({ label, before: left, after: right });
  }
  for (const field of systemFields) add(`System ${field}`, before.system[field], after.system[field]);
  for (const tool of tools) add(tool, before.tools[tool], after.tools[tool]);
  for (const name of locks) {
    const left = before.lockfiles[name];
    const right = after.lockfiles[name];
    if (left?.sha256 !== right?.sha256 || left?.bytes !== right?.bytes) {
      changes.push({ label: name, before: left, after: right });
    }
  }
  return changes;
}

function display(value) {
  if (value === undefined) return 'absent';
  if (value === null) return 'unavailable';
  if (typeof value === 'string') return JSON.stringify(value);
  return `${value.bytes} bytes, SHA-256 ${value.sha256}`;
}

async function readReport(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error(`Could not read JSON from ${JSON.stringify(file)}.`);
    throw error;
  }
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (!command || command === '--help' || command === '-h') {
    process.stdout.write(usage);
    return;
  }
  try {
    if (command === 'capture') {
      const { values } = parseArgs({ args, options: {
        project: { type: 'string', default: '.' },
        output: { type: 'string' }
      } });
      const report = JSON.stringify(await capture(values.project), null, 2) + '\n';
      if (values.output) await writeFile(values.output, report, { flag: 'wx' });
      else process.stdout.write(report);
      return;
    }
    if (command !== 'compare' || args.length !== 2) throw new Error('Use capture or compare. Run with --help for usage.');
    const changes = compare(...await Promise.all(args.map(readReport)));
    if (!changes.length) console.log('No differences found.');
    for (const item of changes) console.log(`${item.label}  ${display(item.before)} → ${display(item.after)}`);
  } catch (error) {
    console.error(`env-compare: ${error.message}`);
    process.exitCode = 2;
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
