import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createFakePluginHost, makeThreadResponse } from '@get-bb/plugin-sdk/testing';
import { experimental_createHostEntryHarness } from '@get-bb/plugin-sdk/testing/host';
import { hostContract, type RepositoryState } from './contracts';
import server from './server';
import host from './host';

let dir: string;
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'thread-house-history-')));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const git = (...args: string[]) => execFileSync('git', args, { stdio: 'pipe' });

async function setup(path: string) {
  const worker = experimental_createHostEntryHarness(host);
  const env = { projectId: 'selected', hostId: 'host', path };
  const plugin = createFakePluginHost({
    pluginId: 'thread-house',
    settings: { project: 'selected' },
    agentSkillIds: ['thread-house'],
    sdk: { environments: { get: async () => ({ ...env }) } },
    experimental_callHostRpc: ({ input }) =>
      worker.experimental_call('probe', hostContract.probe.input.parse(input)),
  });
  await server(plugin.bb);
  let { harness } = plugin;
  return {
    env,
    async read(id = 'env') {
      const result = (await harness.behavior.callRpc('state', {
        threadIds: [],
        environmentIds: [id],
        refresh: true,
      })) as RepositoryState;
      return result.environments[0];
    },
    async event(event: 'thread.created' | 'thread.active', projectId = env.projectId) {
      const thread = makeThreadResponse({ projectId, environmentId: 'env' });
      expect((await harness.behavior.emitThreadEvent(event, { thread })).errors).toEqual([]);
    },
    async reload() {
      harness = (await harness.lifecycle.reload(server)).harness;
    },
    async dispose() {
      await harness.lifecycle.dispose();
      await worker.experimental_dispose();
    },
  };
}

it('retains a verified checkout after removal and reload only on its original host and path', async () => {
  const path = join(dir, 'repo');
  git('init', '--quiet', path);
  const fixture = await setup(path);
  try {
    const actual = await fixture.read();
    expect(actual.repository?.path).toBe(path);
    renameSync(path, join(dir, 'gone'));
    await fixture.reload();
    expect((await fixture.read()).repository?.path).toBe(path);
    expect((await fixture.read('other')).repository).toBeNull();
    fixture.env.hostId = 'other';
    expect((await fixture.read()).repository).toBeNull();
    fixture.env.hostId = 'host';
    fixture.env.path = join(dir, 'elsewhere');
    expect((await fixture.read()).repository).toBeNull();
    fixture.env.path = path;
    mkdirSync(path);
    expect((await fixture.read()).repository).toBeNull();
    git('init', '--quiet', path);
    git('-C', path, 'remote', 'add', 'origin', 'https://example.invalid/another/repo.git');
    expect((await fixture.read()).repository?.origin).toBe('example.invalid/another/repo');
    renameSync(path, join(dir, 'replacement'));
    await fixture.reload();
    expect((await fixture.read()).repository?.origin).toBe('example.invalid/another/repo');
  } finally {
    await fixture.dispose();
  }
});

it('captures a short lived clone when work starts without an open sidebar', async () => {
  const source = join(dir, 'source'),
    build = join(dir, 'build'),
    review = join(dir, 'review');
  const fixture = await setup(review);
  try {
    await fixture.event('thread.created');
    git('init', '--quiet', source);
    git('clone', '--no-hardlinks', source, build);
    git('clone', '--no-hardlinks', build, review);
    await fixture.event('thread.active');
    renameSync(review, join(dir, 'gone'));
    await fixture.reload();
    const row = await fixture.read();
    expect(row.repository?.label).toBe('review');
    expect(row.repository?.cloneOf).toEqual({
      id: 'host:' + join(source, '.git'),
      path: source,
      label: 'source',
      hostId: 'host',
    });
  } finally {
    await fixture.dispose();
  }
});

it('ignores lifecycle events for projects outside the configured project', async () => {
  const path = join(dir, 'repo');
  git('init', '--quiet', path);
  const fixture = await setup(path);
  try {
    await fixture.event('thread.created', 'another');
    await fixture.event('thread.active', 'another');
    renameSync(path, join(dir, 'gone'));
    await fixture.reload();
    expect((await fixture.read()).repository).toBeNull();
  } finally {
    await fixture.dispose();
  }
});
