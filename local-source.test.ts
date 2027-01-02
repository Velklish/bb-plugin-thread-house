import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { experimental_createHostEntryHarness } from '@get-bb/plugin-sdk/testing/host';
import host from './host';

const git = (...args: string[]) => execFileSync('git', args, { stdio: 'pipe' });
let dir: string;
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'house-clones-')));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function init(name: string, origin?: string) {
  const path = join(dir, name);
  git('init', '--quiet', path);
  if (origin) git('-C', path, 'remote', 'add', 'origin', origin);
  return path;
}
async function sources(...paths: string[]) {
  const worker = experimental_createHostEntryHarness(host);
  try {
    const result = await worker.experimental_call('probe', { paths });
    return result.flatMap((r) => (r.cloneOf ? [{ path: r.path, ...r.cloneOf }] : []));
  } finally {
    await worker.experimental_dispose();
  }
}

it('traces real clones and a second-generation review back to the same Git directory', async () => {
  const root = init('library one', 'https://example.invalid/tools/library.git');
  const task = join(dir, 'build'),
    review = join(dir, 'review');
  git('clone', '--no-hardlinks', root, task);
  git('clone', '--no-hardlinks', task, review);
  const target = { root, label: 'library one', commonDir: join(root, '.git') };
  expect(await sources(review, task, root)).toEqual([
    { path: review, ...target },
    { path: task, ...target },
  ]);
});

it('resolves relative and file origins without requiring a thread at the source', async () => {
  const root = init('source tree');
  const a = init('first', '../source tree/.git');
  const b = init('second', pathToFileURL(root).href);
  expect((await sources(a, b)).map((r) => r.root)).toEqual([root, root]);
});

it('keeps unrelated, missing, cyclic and non-root origins separate', async () => {
  const root = init('root');
  const child = join(root, 'docs');
  mkdirSync(child);
  const a = init('a', join(dir, 'b')),
    b = init('b', a);
  const good = init('independent-name', root);
  const found = await sources(
    a,
    b,
    init('missing', join(dir, 'gone')),
    init('nested', child),
    init('team-900'),
    init('network', 'git@example.invalid:path.git'),
    init('unc', 'file://elsewhere/repo'),
    good,
  );
  expect(found).toEqual([{ path: good, root, commonDir: join(root, '.git'), label: 'root' }]);
});
