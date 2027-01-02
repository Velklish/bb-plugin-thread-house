import { expect, it } from 'vitest';
import { organize, rowsFor } from './sidebar';
import { parsePreferences } from './preferences';
import { DAY, NOW, repository, thread } from './test-fixtures';

const other = {
  ...repository,
  id: 'host:/second/.git',
  label: 'second',
  path: '/second',
  origin: 'example.org/second',
};
const gone = { ...thread('child').environment!, id: 'removed', path: '/old/worktree' };

it('uses the nearest known ancestor without storing its guess or changing thread counts', () => {
  const threads = [
    thread('leaf', { parentThreadId: 'lost', environment: null, host: null, status: 'active' }),
    thread('lost', { parentThreadId: 'parent', environment: gone, updatedAt: NOW - 2 * DAY }),
    thread('parent', { parentThreadId: 'root', environment: { ...gone, id: 'second' } }),
    thread('root'),
  ];
  const prefs = parsePreferences({});
  const data = {
    environments: new Map([
      ['env', repository],
      ['second', other],
      ['removed', null],
    ]),
    assignments: new Map(),
    missing: new Set(['removed']),
  };
  const render = () =>
    organize({
      threads,
      enabled: 'workspace',
      opened: null,
      providers: new Map(),
      projects: new Map(),
      statuses: new Map(),
      prefs,
      data,
    });
  const m = render();
  expect(m.byId.get('leaf')?.folder).toBe('second');
  expect(m.byId.get('lost')?.folder).toBe('second');
  expect(m.byId.get('leaf')?.folderHint).toBe('Folder inferred from “parent”');
  expect(m.byId.get('parent')?.folderHint).toBeUndefined();
  expect(m.Active.map((e) => e.folder)).toEqual(['second']);
  expect(m.Threads[0].children[0].children[0].children[0].thread?.id).toBe('leaf');
  const count = (period: 'all' | '1') =>
    rowsFor(m, 'Folders', '', new Set(), period, NOW, null).find((r) => r.item.title === 'second')?.count;
  expect([count('all'), count('1')]).toEqual([3, 2]);
  expect(data.environments.get('removed')).toBeNull();
  expect(data.assignments.size).toBe(0);
  expect(prefs.threadFolders).toEqual({});
  data.environments.set('removed', repository);
  expect(render().byId.get('leaf')?.folder).toBe('sample-app');
  expect(render().byId.get('lost')?.folderHint).toBeUndefined();
});

it('preserves own folders, manual choices and host and project boundaries', () => {
  const threads = [
    thread('parent'),
    thread('own', { parentThreadId: 'parent', environment: { ...gone, id: 'second' } }),
    ...['manual', 'custom', 'separate', 'unknown'].map((id) =>
      thread(id, { parentThreadId: 'parent', environment: gone }),
    ),
    thread('another host', {
      parentThreadId: 'parent',
      environment: gone,
      host: { ...thread('x').host!, id: 'other' },
    }),
    thread('other', { projectId: 'outside' }),
    thread('another project', { parentThreadId: 'other', environment: gone }),
    thread('non-git', { parentThreadId: 'parent', environment: { ...gone, id: 'non-git' } }),
    thread('missing root', { environment: gone }),
    thread('pending', { parentThreadId: 'parent', environment: { ...gone, id: 'loading' } }),
  ];
  const prefs = parsePreferences({
    customFolders: { mine: { projectId: 'workspace', label: 'Mine' } },
    threadFolders: { custom: 'mine', separate: JSON.stringify(['workspace', null]) },
  });
  const data = {
    environments: new Map([
      ['env', repository],
      ['second', other],
      ['removed', null],
      ['non-git', null],
    ]),
    assignments: new Map([['manual', other]]),
    missing: new Set(['removed']),
  };
  const model = organize({
    threads,
    enabled: 'workspace',
    opened: null,
    providers: new Map(),
    projects: new Map(),
    statuses: new Map(),
    prefs,
    data,
  });
  const folder = (id: string) => model.byId.get(id)?.folder;
  expect(['own', 'manual', 'custom', 'pending'].map(folder)).toEqual([
    'second',
    'second',
    'Mine',
    'worktree',
  ]);
  for (const id of ['separate', 'another host', 'another project', 'missing root', 'non-git'])
    expect(folder(id)).toBe('Unassigned');
  for (const id of ['manual', 'custom', 'separate', 'own'])
    expect(model.byId.get(id)?.folderHint).toBeUndefined();
  expect(folder('unknown')).toBe('sample-app');
});
