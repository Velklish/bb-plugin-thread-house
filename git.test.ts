import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { normalizeOrigin, probeRepository } from './git';

const run = promisify(execFile);
let directory: string;
let repo: string;
let worktree: string;
beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'thread-house-test-'));
  repo = join(directory, 'repo with spaces');
  worktree = join(directory, 'worker');
  await mkdir(repo);
  await run('git', ['init', '-b', 'main', repo]);
  await run('git', [
    '-C',
    repo,
    '-c',
    'user.name=Plugin test',
    '-c',
    'user.email=test@example.invalid',
    'commit',
    '--allow-empty',
    '-m',
    'fixture',
  ]);
  await run('git', ['-C', repo, 'worktree', 'add', '--detach', worktree]);
});
afterAll(async () => {
  if (directory) await rm(directory, { recursive: true, force: true });
});
it('resolves a real checkout and worktree to the same Git common directory', async () => {
  const base = await probeRepository(repo);
  const worker = await probeRepository(worktree);
  expect(base.error).toBeNull();
  expect(worker.error).toBeNull();
  expect(base.root).toBe(await realpath(repo));
  expect(worker.root).toBe(await realpath(worktree));
  expect(worker.label).toBe(base.label);
  expect(worker.commonDir).toBe(base.commonDir);
});
it.each(['sample.git', 'sample/.git'])(
  'gives a checkout and worktree a shared label with separate Git metadata at %s',
  async (name) => {
    const fixture = await mkdtemp(join(directory, 'separate-'));
    const checkout = join(fixture, process.platform === 'win32' ? 'checkout' : 'checkout \r');
    const metadata = join(fixture, name);
    const linked = join(fixture, process.platform === 'win32' ? 'worker' : 'worker\nline ');
    await mkdir(join(fixture, 'sample'));
    await run('git', ['init', '-b', 'main', '--separate-git-dir', metadata, checkout]);
    await run('git', [
      '-C',
      checkout,
      '-c',
      'user.name=Plugin test',
      '-c',
      'user.email=test@example.invalid',
      'commit',
      '--allow-empty',
      '-m',
      'fixture',
    ]);
    await run('git', ['-C', checkout, 'worktree', 'add', '--detach', linked]);
    await run('git', ['-C', checkout, 'config', 'extensions.worktreeConfig', 'true']);
    await run('git', ['-C', checkout, 'remote', 'add', 'origin', 'https://github.com/example/sample.git']);
    await run('git', [
      '-C',
      linked,
      'config',
      '--worktree',
      'remote.origin.url',
      'https://github.com/example/worker.git',
    ]);
    const direct = await probeRepository(checkout),
      worker = await probeRepository(linked);
    expect(direct).toMatchObject({
      root: await realpath(checkout),
      commonDir: await realpath(metadata),
      label: 'sample',
      origin: 'github.com/example/sample',
      error: null,
    });
    expect(worker).toMatchObject({
      root: await realpath(linked),
      commonDir: direct.commonDir,
      label: direct.label,
      origin: direct.origin,
      error: null,
    });
  },
);
it('treats an existing non-Git directory as unassigned', async () => {
  expect(await probeRepository(directory)).toEqual({
    path: directory,
    root: null,
    commonDir: null,
    error: null,
  });
});
it('reports a missing checkout instead of pretending it is a non-Git directory', async () => {
  const result = await probeRepository(join(directory, 'missing'));
  expect(result.error).toContain('cannot change to');
  expect(result.missing).toBe(true);
});
it('reports an existing non-directory path as a Git error, not a missing checkout', async () => {
  const file = join(directory, 'file');
  await writeFile(file, '');
  const result = await probeRepository(file);
  expect(result.error).toBeTruthy();
  expect(result.missing).toBeUndefined();
});
it('rejects relative paths at the host boundary', async () => {
  expect((await probeRepository('../repo')).error).toBe('Repository path must be absolute.');
});
it('propagates cancellation', async () => {
  const controller = new AbortController();
  controller.abort();
  await expect(probeRepository(repo, controller.signal)).rejects.toHaveProperty('name', 'AbortError');
});
it.each([
  ['https://github.com/example/sample-app.git', 'github.com/example/sample-app'],
  ['git@github.com:example/sample-app.git', 'github.com/example/sample-app'],
  [
    'ssh://git@git.example.com/example-tools/workspace-cli.git/',
    'git.example.com/example-tools/workspace-cli',
  ],
  ['https://user:secret@github.com/example/sample-app.git?token=secret', 'github.com/example/sample-app'],
])('normalizes the origin %s without transporting credentials', (value, expected) => {
  expect(normalizeOrigin(value)).toBe(expected);
});
it.each(['/work/sample-app', '../sample-app', 'not a URL'])(
  'does not infer a network identity from %s',
  (value) => {
    expect(normalizeOrigin(value)).toBeUndefined();
  },
);
it('keeps a non-default remote port in the repository identity', () => {
  expect(normalizeOrigin('ssh://git@git.example.com:2222/example-tools/workspace-cli.git')).toBe(
    'git.example.com:2222/example-tools/workspace-cli',
  );
});
it('discovers matching origins from two independent Git clones', async () => {
  const source = join(directory, 'sample-app');
  const clone = join(directory, 'release-sample-app');
  await run('git', ['clone', '--no-hardlinks', repo, source]);
  await run('git', ['clone', '--no-hardlinks', repo, clone]);
  await run('git', [
    '-C',
    source,
    'remote',
    'set-url',
    'origin',
    'https://github.com/example/sample-app.git',
  ]);
  await run('git', ['-C', clone, 'remote', 'set-url', 'origin', 'git@github.com:example/sample-app.git']);
  const base = await probeRepository(source),
    worker = await probeRepository(clone);
  expect(base.origin).toBe('github.com/example/sample-app');
  expect(worker.origin).toBe(base.origin);
  expect(worker.commonDir).not.toBe(base.commonDir);
});
