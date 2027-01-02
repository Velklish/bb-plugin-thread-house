// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, waitFor } from '@testing-library/react';
import { loadPluginApp, renderSlot } from '@get-bb/plugin-sdk/testing/app';
import app, { ThreadHouseList } from './app';
import { activity, organize, rowsFor } from './sidebar';
import { NOW, DAY, repository, thread } from './test-fixtures';
import { parsePreferences, STORAGE_KEY } from './preferences';

const cleanup: (() => void)[] = [];
// The SDK fixture keeps the same array by reference. Deliver an immutable snapshot on each host render.
vi.mock('@get-bb/plugin-sdk/app', async (importOriginal) => {
  const sdk = await importOriginal<typeof import('@get-bb/plugin-sdk/app')>();
  return {
    ...sdk,
    experimental_useSidebarThreads: () => {
      const snapshot = sdk.experimental_useSidebarThreads();
      return { ...snapshot, threads: [...snapshot.threads] };
    },
  };
});
const prefsKey = STORAGE_KEY + ':workspace';
beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('PointerEvent', MouseEvent);
});
afterEach(() => {
  for (const fn of cleanup.splice(0)) fn();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const repo = (agent: string) => ({
  ...repository,
  id: agent,
  path: '/work/bb-' + agent + '/repo',
  label: 'repo',
});
const assignments = ['codex', 'opencode', 'cursor'].map((id) => ({ threadId: id, repository: repo(id) }));
const tree = () => [
  thread('root'),
  thread('DEMO-42', { parentThreadId: 'root' }),
  ...assignments.map(({ threadId: id }) =>
    thread(id, {
      title: 'DEMO-42 test ' + id,
      displayTitle: 'DEMO-42 test ' + id,
      updatedAt: Date.now(),
      parentThreadId: 'DEMO-42',
      providerId: id,
      status: id === 'cursor' ? 'idle' : 'active',
    }),
  ),
];
async function mount(threads = tree(), activeThreadId: string | null = 'codex') {
  const plugin = await loadPluginApp(async () => app);
  const host = document.createElement('div');
  Object.defineProperty(host, 'clientHeight', { value: 610 });
  const locations = vi.fn(() => ({
    environments: [{ environmentId: 'env', repository, error: null }],
    assignments,
  }));
  const props = {
    activeThreadId,
    activeProjectId: 'workspace',
    isCompactViewport: false,
    experimental_scrollElement: host,
    onNavigate: vi.fn(),
  };
  const slot = renderSlot(plugin.threadLists[0], props, {
    settings: { project: 'workspace' },
    sidebarThreads: {
      status: 'ready',
      projects: [{ id: 'workspace', name: 'workspace', isPersonal: false, href: '/', settingsHref: '/' }],
      sections: [],
      threads,
    },
    rpc: { state: locations },
  });
  cleanup.push(() => slot.lifecycle.unmount());
  await waitFor(() => expect(locations).toHaveBeenCalled());
  await act(async () => {});
  const tab = (name: string) => fireEvent.click(slot.getByText(name, { selector: 'button' }));
  const ids = () =>
    Array.from(slot.container.querySelectorAll<HTMLElement>('[data-thread]')).map(
      (row) => row.dataset.thread,
    );
  return { slot, ids, tab, locations, host, props };
}
it('counts the agents actually working once and excludes parents, pending, hidden and archived rows', async () => {
  const { slot, ids } = await mount([
    ...tree(),
    thread('pending', { status: 'active', hasPendingInteraction: true }),
    thread('hidden', { status: 'active', isHidden: true }),
    thread('archived', { status: 'active', isArchived: true }),
    thread('background', {
      activity: { workflows: 0, backgroundAgents: 2, backgroundCommands: 1, planMode: 0 },
    }),
    thread('other', { projectId: 'other', status: 'starting' }),
  ]);
  expect(ids().sort((a, b) => (a ?? '').localeCompare(b ?? ''))).toEqual([
    'background',
    'codex',
    'opencode',
    'other',
  ]);
  expect(slot.getByRole('button', { name: /^Active/ }).textContent).toBe('Active4');
  expect(slot.getByText('Background')).toBeTruthy();
  expect(slot.getByText(/codex · bb-codex\/repo/)).toBeTruthy();
});

it('keeps every project in the Threads tree and separates equal repositories by project', () => {
  const first = thread('first', {
    projectId: 'one',
    updatedAt: NOW,
    host: { id: 'host-a', name: 'Phone', experimental_icon: 'Laptop' },
  });
  const second = thread('second', {
    projectId: 'two',
    updatedAt: NOW - DAY,
    host: { id: 'host-b', name: 'Mac', experimental_icon: 'Laptop' },
    environment: { ...thread('second').environment!, id: 'other-env', path: '/work/sample-app' },
  });
  const model = organize({
    threads: [first, second],
    enabled: '',
    opened: null,
    prefs: parsePreferences({}),
    data: { assignments: new Map(), environments: new Map() },
    providers: new Map(),
    projects: new Map([
      ['one', 'One'],
      ['two', 'Two'],
    ]),
    statuses: new Map(),
  });
  expect(model.Threads.map((entry) => entry.thread?.id)).toEqual(['first', 'second']);
  expect(model.Folders.map((entry) => entry.title)).toEqual(['One', 'Two']);
  expect(model.Folders.flatMap((entry) => entry.children).map((entry) => entry.title)).toEqual([
    'sample-app',
    'sample-app',
  ]);
  expect(model.Threads.map((entry) => [entry.project, entry.machine])).toEqual([
    ['One', 'Phone'],
    ['Two', 'Mac'],
  ]);
});
it('reveals the current child, both ancestors once, and its repository without changing the route', async () => {
  const { slot, ids } = await mount();
  fireEvent.click(slot.getByLabelText('Show in Threads · DEMO-42 test codex'));
  expect(ids()).toEqual(['root', 'DEMO-42', 'codex', 'cursor', 'opencode']);
  fireEvent.click(slot.getByLabelText('Show in Folders'));
  expect(ids()).toEqual(['codex']);
  for (const a of assignments)
    expect(slot.getByText('bb-' + a.threadId + '/repo', { selector: '.thp-title' })).toBeTruthy();
  expect(slot.inspection.navigateCalls).toEqual([]);
});
it('navigates to a different live thread using BB', async () => {
  const { slot } = await mount();
  fireEvent.click(slot.container.querySelector('[data-thread="opencode"] a')!);
  expect(slot.inspection.navigateCalls).toContainEqual(
    expect.objectContaining({ method: 'toThread', threadId: 'opencode' }),
  );
});
it('searches inside collapsed branches and clears with Escape', async () => {
  const { slot, ids, tab } = await mount();
  tab('Threads');
  fireEvent.click(slot.getByLabelText('Collapse all'));
  expect(ids()).toEqual(['root']);
  const input = slot.getByLabelText('Search threads and folders');
  fireEvent.change(input, { target: { value: 'DEMO-42 test' } });
  expect(ids()).toHaveLength(3);
  fireEvent.keyDown(input, { key: 'Escape' });
  expect((input as HTMLInputElement).value).toBe('');
  tab('Active');
  fireEvent.change(slot.getByLabelText('Search active threads'), { target: { value: 'cursor' } });
  expect(ids()).toEqual([]);
  expect(slot.getByText('No matching active threads')).toBeTruthy();
});
it('updates the activity counter as work starts and finishes without rescanning Git', async () => {
  const threads = [thread('idle')];
  const { slot, ids, locations, props } = await mount(threads, null);
  expect(slot.getByText('No active threads')).toBeTruthy();
  // The host supplies a new sidebar snapshot. emitRealtime only notifies the plugin's own RPC channels.
  function update(row: ReturnType<typeof thread>) {
    threads[0] = row;
    slot.lifecycle.rerender(<ThreadHouseList {...props} />);
  }
  update(thread('idle', { status: 'active', indicator: 'runtime' }));
  expect(ids()).toEqual(['idle']);
  update(thread('idle', { status: 'active', indicator: 'waiting-for-input' }));
  expect(ids()).toEqual([]);
  update(thread('idle', { indicator: 'background-command' }));
  expect(slot.getByText('Background')).toBeTruthy();
  update(thread('idle', { indicator: 'unread-success', isUnread: true }));
  expect(slot.getByText('No active threads')).toBeTruthy();
  expect(locations).toHaveBeenCalledTimes(1);
});
it('keeps the original preferences intact and active work outside the date filter', async () => {
  const prefs = JSON.stringify({
    period: '1',
    customFolders: { mine: { projectId: 'workspace', label: 'Mine' } },
    threadFolders: { codex: 'mine' },
  });
  localStorage.setItem(prefsKey, prefs);
  const { slot, ids, tab } = await mount([
    ...tree(),
    thread('very old', { updatedAt: Date.now() - 50 * DAY }),
  ]);
  expect(ids()).toContain('codex');
  tab('Folders');
  expect(slot.getByText('Mine', { selector: '.thp-title' })).toBeTruthy();
  fireEvent.change(slot.getByLabelText('Updated'), { target: { value: 'all' } });
  expect(localStorage.getItem(prefsKey)).toBe(prefs);
});
it('windows large lists and supports keyboard navigation to the very last thread', async () => {
  const updatedAt = Date.now();
  const { slot, ids, tab, host, locations } = await mount(
    Array.from({ length: 1101 }, (_, i) => thread(String(i).padStart(4, '0'), { updatedAt })),
    null,
  );
  tab('Threads');
  expect(ids().length).toBeLessThan(35);
  expect(locations).toHaveBeenCalledTimes(6);
  const first = slot.container.querySelector<HTMLElement>('[data-primary]')!;
  fireEvent.keyDown(first, { key: 'End' });
  expect(host.scrollTop).toBeGreaterThan(30000);
  expect(ids()).toContain('1100');
  expect(document.activeElement?.closest<HTMLElement>('[data-thread]')?.dataset.thread).toBe('1100');
});
it('distinguishes real runtime activity from host wait and queued messages', () => {
  expect(activity(thread('provision', { runtimeStatus: 'provisioning' }))).toBe('Starting');
  expect(activity(thread('stop', { status: 'stopping' }))).toBe('Stopping');
  expect(activity(thread('waiting', { status: 'active', runtimeStatus: 'waiting-for-host' }))).toBeNull();
  expect(activity(thread('queued', { indicator: 'queued-waiting', queuedWork: 'waiting' }))).toBeNull();
  expect(activity(thread('draft', { indicator: 'draft' }))).toBeNull();
});

it('counts only updates in the chosen period, even when the folder is collapsed', async () => {
  const now = Date.now();
  const threads = [0, 2, 2, 6, 9].map((days, i) => thread('age' + i, { updatedAt: now - days * DAY }));
  const { tab, slot, ids } = await mount(threads, null);
  tab('Folders');
  const period = slot.getByLabelText('Updated');
  const count = () => slot.container.querySelector('.thp-group .thp-count')!;
  for (const [value, expected] of [
    ['1', '1'],
    ['3', '3'],
    ['7', '4'],
    ['all', '5'],
    ['1', '1'],
  ]) {
    fireEvent.change(period, { target: { value } });
    expect(count().textContent).toBe(expected);
    fireEvent.click(slot.getByText('sample-app', { selector: '.thp-title' }));
    expect(ids()).toHaveLength(Number(expected));
    expect(count().textContent).toBe(expected);
    fireEvent.click(slot.getByText('sample-app', { selector: '.thp-title' }));
  }
  expect(count().getAttribute('title')).toMatch(/24 hours/i);
});

it('keeps the selected period across reloads and keeps the editor preferences intact', async () => {
  localStorage.setItem(prefsKey, JSON.stringify({ period: '3' }));
  const first = await mount();
  first.tab('Folders');
  fireEvent.change(first.slot.getByLabelText('Updated'), { target: { value: '7' } });
  cleanup.pop()!();
  const second = await mount();
  expect((second.slot.getByLabelText('Updated') as HTMLSelectElement).value).toBe('7');
  expect(localStorage.getItem(prefsKey)).toBe(JSON.stringify({ period: '3' }));
});

it('draws the last connector at the last visible child and separates the next root', async () => {
  const now = Date.now();
  const issue = 'FOO-43.7 — Child task';
  const { slot, tab } = await mount(
    [
      thread('root', { updatedAt: now }),
      thread(issue, { updatedAt: now - 1, parentThreadId: 'root' }),
      thread('older', { updatedAt: now - 2 * DAY, parentThreadId: 'root' }),
      thread('next', { updatedAt: now - 10 }),
    ],
    issue,
  );
  tab('Threads');
  expect(slot.container.querySelector('.thp-parent .thp-wrap')?.textContent).toBe('root');
  expect(slot.container.querySelector('.thp-parent .thp-wrap')?.firstChild?.nodeType).toBe(Node.TEXT_NODE);
  expect(slot.container.querySelector('.thp-ticket')?.textContent?.trim()).toBe('FOO-43.7');
  expect(slot.container.querySelector('.thp-elbow.thp-end')).toBeTruthy();
  expect(slot.container.querySelector(".thp-break [data-thread='next']")).toBeTruthy();
  expect(slot.container.querySelector("[data-thread='older']")).toBeNull();
});

it('uses the same parent and child layout in Folders and Threads', async () => {
  const now = Date.now();
  const child = thread('child', {
    title: 'PROJ-71.3 — Child task',
    displayTitle: 'PROJ-71.3 — Child task',
    updatedAt: now,
    parentThreadId: 'parent',
  });
  const { slot, tab } = await mount([thread('parent', { updatedAt: now - DAY * 2 }), child], 'child');
  tab('Threads');
  const row = () => slot.container.querySelector<HTMLElement>('[data-thread="child"]')!;
  const height = (el: Element) => el.closest<HTMLElement>('.thp-slot')!.style.height;
  const rootHeight = height(slot.container.querySelector('[data-thread="parent"]')!);
  const childHeight = height(row());
  tab('Folders');
  const group = slot.container.querySelector('.thp-group')!;
  expect(height(group)).toBe(rootHeight);
  expect(height(row())).toBe(childHeight);
  expect(slot.getByLabelText('Show in Threads').querySelector('.thp-chat')).toBeTruthy();
  expect(group.querySelector('.thp-wrap')?.textContent).toBe('sample-app');
  expect(group.querySelector('.thp-count')?.textContent).toBe('1');
  expect(row().querySelector('.thp-ticket')?.textContent?.trim()).toBe('PROJ-71.3');
  expect(row().querySelector('[aria-current="page"]')).toBeTruthy();
  expect(slot.container.querySelector('.thp-elbow.thp-end')).toBeTruthy();
  fireEvent.keyDown(group, { key: 'ArrowLeft' });
  expect(slot.container.querySelector('[data-thread]')).toBeNull();
  fireEvent.keyDown(group, { key: 'ArrowRight' });
  expect(row()).toBeTruthy();
  expect(slot.inspection.navigateCalls).toEqual([]);
});

it('connects nested folders, closes the last guide and keeps search flat', async () => {
  const now = Date.now();
  localStorage.setItem(
    prefsKey,
    JSON.stringify({
      customFolders: {
        top: { projectId: 'workspace', label: 'Top' },
        inner: { projectId: 'workspace', label: 'Inner' },
      },
      folderParents: { inner: 'top' },
      threadFolders: { child: 'inner' },
    }),
  );
  const { slot, tab, ids } = await mount(
    [thread('child', { updatedAt: now }), thread('next', { updatedAt: now - 1 })],
    'child',
  );
  tab('Folders');
  const branch = slot.container.querySelector('[data-thread="child"]')!.closest('.thp-slot')!;
  expect(branch.querySelector('.thp-elbow.thp-end')).toBeTruthy();
  expect(branch.querySelector('[aria-level="3"]')).toBeTruthy();
  expect(slot.container.querySelector('.thp-break .thp-group .thp-title')?.textContent).toBe('sample-app');
  const input = slot.getByLabelText('Search threads and folders');
  fireEvent.change(input, { target: { value: 'child' } });
  expect(ids()).toEqual(['child']);
  expect(slot.container.querySelector('.thp-guides,.thp-wrap,.thp-group')).toBeNull();
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(slot.container.querySelectorAll('.thp-guides')).toHaveLength(2);
});

it('counts only recent descendants in Threads without counting their old parents', async () => {
  const now = Date.now();
  const { tab, slot } = await mount(
    [
      thread('root', { updatedAt: now }),
      thread('new', { updatedAt: now, parentThreadId: 'root' }),
      thread('old', { updatedAt: now - 8 * DAY, parentThreadId: 'root' }),
      thread('grandchild', { parentThreadId: 'old', updatedAt: now }),
      thread('past', { updatedAt: now - 8 * DAY, parentThreadId: 'root' }),
    ],
    null,
  );
  tab('Threads');
  fireEvent.change(slot.getByLabelText('Updated'), { target: { value: '1' } });
  const root = slot.container.querySelector('[data-thread="root"]')!;
  expect(root.querySelector('.thp-count')?.textContent).toBe('2');
  fireEvent.click(slot.getByLabelText('Expand root'));
  expect(slot.container.querySelector('[data-thread="past"]')).toBeNull();
  expect(slot.container.querySelector('[data-thread="old"] .thp-count')?.textContent).toBe('1');
});

it('counts only matching timestamps across nested folders even at the 24h boundary', () => {
  const prefs = parsePreferences({
    customFolders: {
      top: { projectId: 'workspace', label: 'Top' },
      inner: { projectId: 'workspace', label: 'Inner' },
    },
    threadFolders: {
      recent: 'top',
      edge: 'inner',
      expired: 'inner',
      pinned: 'inner',
      working: 'inner',
      other: 'inner',
    },
    folderParents: { inner: 'top' },
  });
  const model = organize({
    enabled: 'workspace',
    opened: 'expired',
    prefs,
    providers: new Map(),
    projects: new Map(),
    statuses: new Map(),
    data: { assignments: new Map(), environments: new Map() },
    threads: [
      thread('recent'),
      thread('edge', { updatedAt: NOW - DAY }),
      thread('expired', { updatedAt: NOW - DAY - 1 }),
      thread('pinned', { updatedAt: NOW - 10 * DAY, isPinned: true }),
      thread('working', { updatedAt: NOW - 10 * DAY, status: 'active' }),
      thread('other', { updatedAt: NOW - 8 * DAY }),
      thread('archived', { isArchived: true }),
      thread('hidden', { isHidden: true }),
    ],
  });
  const counts = (now: number) =>
    rowsFor(model, 'Folders', '', new Set(['f:top', 'f:inner']), '1', now, 'expired')
      .filter((r) => !r.item.thread)
      .map((r) => [r.item.title, r.count]);
  expect(counts(NOW)).toEqual([
    ['Top', 2],
    ['Inner', 1],
  ]);
  expect(counts(NOW + 1)).toEqual([
    ['Top', 1],
    ['Inner', 0],
  ]);
  expect(model.Active.map((e) => e.thread?.id)).toEqual(['working']);
});

it('groups local copies under their source and counts each recent thread once', () => {
  const copy = { ...repo('build'), cloneOf: repository };
  const review = { ...repo('review'), cloneOf: repository };
  const data = {
    environments: new Map([['env', repository]]),
    assignments: new Map([
      ['build', copy],
      ['review', review],
    ]),
  };
  const model = organize({
    enabled: 'workspace',
    opened: 'review',
    prefs: parsePreferences({}),
    providers: new Map(),
    projects: new Map(),
    statuses: new Map(),
    data,
    threads: [
      thread('source', { updatedAt: NOW - 2 * DAY }),
      thread('build', { parentThreadId: 'source' }),
      thread('review', {
        parentThreadId: 'build',
        status: 'active',
        environment: { ...thread('review').environment!, path: review.path },
      }),
    ],
  });
  expect(model.Folders.map((f) => f.title)).toEqual(['sample-app']);
  const open = new Set([model.Folders[0].key]);
  const day = rowsFor(model, 'Folders', '', open, '1', NOW, null);
  expect(day[0].count).toBe(2);
  expect(
    day
      .slice(1)
      .map((r) => r.item.thread?.id)
      .sort((a, b) => (a ?? '').localeCompare(b ?? '')),
  ).toEqual(['build', 'review']);
  expect(rowsFor(model, 'Folders', '', open, 'all', NOW, null)[0].count).toBe(3);
  expect(model.Active.map((e) => e.folder)).toEqual(['sample-app']);
  expect(model.Threads[0].children[0].children[0].thread?.id).toBe('review');
  expect(rowsFor(model, 'Folders', 'bb-review', open, '1', NOW, null).map((r) => r.item.thread?.id)).toEqual([
    'review',
  ]);
});

it('uses the source when it has no thread and preserves manual placement', () => {
  const copy = { ...repo('build'), cloneOf: repository };
  const separate = { ...repo('manual'), label: 'Keep separate' };
  const model = organize({
    enabled: 'workspace',
    opened: null,
    providers: new Map(),
    projects: new Map(),
    statuses: new Map(),
    prefs: parsePreferences({
      groupWith: { manual: separate },
      threadFolders: { personal: 'mine' },
      customFolders: { mine: { projectId: 'workspace', label: 'Mine' } },
    }),
    data: {
      environments: new Map([['env', copy]]),
      assignments: new Map([['manual', { ...separate, cloneOf: repository }]]),
    },
    threads: [thread('build'), thread('manual'), thread('personal')],
  });
  expect(model.byId.get('build')?.folder).toBe('sample-app');
  expect(model.byId.get('manual')?.folder).toBe('Keep separate');
  expect(model.byId.get('personal')?.folder).toBe('Mine');
});

it('labels clones by their source when a second repository shares its name', () => {
  const source = {
    ...repository,
    id: 'host:/work/tools/sample-app/.git',
    path: '/work/tools/sample-app',
    origin: 'example.org/tools/sample-app',
  };
  const worktree = { ...source, path: '/tmp/feature-branch' };
  const unrelated = { ...repository, id: 'host:/work/other/sample-app/.git', path: '/tmp/test-branch' };
  const model = organize({
    enabled: 'workspace',
    opened: null,
    providers: new Map(),
    projects: new Map(),
    statuses: new Map(),
    prefs: parsePreferences({}),
    data: {
      environments: new Map([['env', worktree]]),
      assignments: new Map([
        ['build', { ...repo('build'), cloneOf: source }],
        ['other', unrelated],
      ]),
    },
    threads: [thread('source'), thread('build'), thread('other')],
  });
  expect(model.byId.get('build')?.folder).toBe('tools/sample-app');
  expect(model.byId.get('source')?.folder).toBe('tools/sample-app');
  expect(model.byId.get('other')?.folder).toBe('other/sample-app');
});
