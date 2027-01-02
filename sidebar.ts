import type {
  PluginSidebarThread as Thread,
  PluginSidebarThreadRowStatus as Status,
} from '@get-bb/plugin-sdk/app';
import {
  groupedRepository,
  repositoryLinks,
  repositoryPath,
  threadRepositories,
  type Locations,
  type Period,
  type Repository,
  type RepositoryGroup,
} from './model';
import { buildFolderTree, flattenFolders, type FolderNode } from './folders';
import { comparePins, effectiveFolderId, threadFolderTarget, type Preferences } from './preferences';

export type View = 'Threads' | 'Folders' | 'Active';
export type Activity = 'Running' | 'Starting' | 'Stopping' | 'Background' | null;
export function activity(t: Thread, status?: Status): Activity {
  if (t.isHidden || t.isArchived || t.hasPendingInteraction || t.indicator === 'waiting-for-input')
    return null;
  if (t.runtimeStatus === 'waiting-for-host') return null;
  if (t.runtimeStatus === 'provisioning' || t.status === 'starting') return 'Starting';
  if (t.status === 'stopping') return 'Stopping';
  if (t.status === 'active' || t.indicator === 'runtime' || t.indicator === 'working-draft') return 'Running';
  if (
    Object.values(t.activity).some((n) => n > 0) ||
    ['background-command', 'background-agent', 'workflow', 'plan-mode'].includes(t.indicator)
  )
    return 'Background';
  return status?.tone === 'running' ? 'Running' : null;
}

function segments(path: string) {
  return path.split(/[\\/]+/).filter(Boolean);
}

function distinctLabels(folders: FolderNode[]) {
  const alike = new Map<string, FolderNode[]>();
  for (const f of folders) {
    const group = alike.get(f.label) ?? [];
    group.push(f);
    alike.set(f.label, group);
  }
  for (const group of alike.values()) {
    if (group.length < 2) continue;
    const paths = group.map((f) => segments(f.repository ? repositoryPath(f.repository) : f.label));
    for (const [index, node] of group.entries()) {
      if (!node.repository) continue;
      const parts = paths[index];
      let size = 2;
      while (
        size < parts.length &&
        paths.some((p, i) => i !== index && p.slice(-size).join('/') === parts.slice(-size).join('/'))
      )
        size++;
      const suffix = parts.slice(-size).join('/');
      const samePath = paths.some((p, i) => i !== index && p.join('/') === parts.join('/'));
      node.label = samePath ? node.repository.hostId + ' · ' + suffix : suffix;
    }
  }
}

export interface Entry {
  key: string;
  title: string;
  thread?: Thread;
  children: Entry[];
  updated: number;
  pin?: Thread;
  running: number;
  waiting: number;
  work: Activity;
  folder: string;
  folderHint?: string;
  provider: string;
  path: string;
  project: string;
  machine: string;
}

function branch(key: string, title: string, path = '', project = '', machine = ''): Entry {
  return {
    key,
    title,
    path,
    children: [],
    updated: 0,
    running: 0,
    waiting: 0,
    work: null,
    folder: '',
    provider: '',
    project,
    machine,
  };
}
function recent(a: Entry, b: Entry) {
  return b.updated - a.updated || a.key.localeCompare(b.key);
}
function order(a: Entry, b: Entry) {
  const pins = a.pin && b.pin ? comparePins(a.pin, b.pin) : Number(!!b.pin) - Number(!!a.pin);
  return pins || Number(!!b.waiting) - Number(!!a.waiting) || recent(a, b);
}
function aggregate(entry: Entry, children: Entry[]) {
  for (const child of children) {
    entry.updated = Math.max(entry.updated, child.updated);
    entry.running += child.running;
    entry.waiting += child.waiting;
    if (child.pin && (!entry.pin || comparePins(child.pin, entry.pin) < 0)) entry.pin = child.pin;
  }
}
function layoutFolders(local: Entry[], prefs: Preferences, data: Locations, projectId: string) {
  const byId = new Map(local.map((e) => [e.thread!.id, e.thread!]));
  const known = new Map<string, Repository>();
  // Saved folder entries can predate local clone discovery. Prefer the live Git metadata.
  for (const r of [
    ...Object.values(prefs.folderRepositories),
    ...Object.values(prefs.groupWith),
    ...data.assignments.values(),
    ...data.environments.values(),
  ]) {
    if (r) known.set(r.id, r);
  }
  const { confirmed, inferred } = threadRepositories(byId, data);
  // Temporary labels are useful during the first scan, but cannot be inherited or saved.
  const loading = new Map<string, Repository>();
  for (const t of byId.values()) {
    const env = t.environment;
    if (confirmed.has(t.id) || !env?.path || !env.id || data.environments.has(env.id)) continue;
    const hostId = t.host?.id ?? '';
    const id = 'checkout:' + JSON.stringify([hostId, env.path]);
    const repo = { id, hostId, path: env.path, label: segments(env.path).at(-1) ?? env.name ?? 'Checkout' };
    loading.set(t.id, repo);
    known.set(id, repo);
  }
  const links = repositoryLinks([...known.values()], new Map(Object.entries(prefs.groupWith)));
  const catalog = new Map([...known.values()].map((r) => [JSON.stringify([projectId, r.id]), r]));
  const groups = new Map<string, RepositoryGroup>();
  const entries = new Map<string, Entry[]>();
  for (const e of local) {
    const t = e.thread!;
    const target = threadFolderTarget(t, byId, prefs);
    const own = confirmed.get(t.id) ?? loading.get(t.id);
    const fallback = target ? undefined : inferred.get(t.id);
    if (fallback) e.folderHint = 'Folder inferred from “' + fallback.parent.displayTitle + '”';
    let repository = groupedRepository(own ?? fallback?.repo ?? null, links);
    let id = JSON.stringify([projectId, repository?.id ?? null]);
    if (target) {
      const destination = catalog.get(target);
      if (
        prefs.customFolders[target]?.projectId === projectId ||
        target === JSON.stringify([projectId, null])
      ) {
        id = target;
        repository = null;
      } else if (destination && destination.hostId === t.host?.id) {
        id = effectiveFolderId(target, prefs, links);
        repository = groupedRepository(destination, links);
      }
    }
    let g = groups.get(id);
    if (!g) {
      g = { projectId, folderId: id, repository, repositories: [], count: 0, updatedAt: 0, roots: [] };
      groups.set(id, g);
      entries.set(id, []);
    }
    g.count++;
    g.updatedAt = Math.max(g.updatedAt, e.updated);
    entries.get(id)!.push(e);
  }
  const all = [...groups.values()];
  const tree = buildFolderTree(all, all, prefs, projectId, links);
  distinctLabels(flattenFolders(tree));
  function folder(f: FolderNode): Entry {
    const row = branch('f:' + f.id, f.label, f.repository ? repositoryPath(f.repository) : '');
    const members = entries.get(f.id) ?? [];
    for (const m of members) m.folder = f.label;
    const mode = prefs.folderSort[f.id];
    const manual = prefs.threadOrder[JSON.stringify([f.id, null])] ?? [];
    members.sort((a, b) => {
      if (mode === 'manual')
        return manual.indexOf(a.thread!.id) - manual.indexOf(b.thread!.id) || recent(a, b);
      if (mode === 'title') return a.title.localeCompare(b.title);
      if (mode === 'created') return b.thread!.createdAt - a.thread!.createdAt;
      return order(a, b);
    });
    row.children = [...f.children.map(folder), ...members];
    aggregate(row, row.children);
    return row;
  }
  return tree.map(folder);
}

interface Inputs {
  threads: readonly Thread[];
  enabled: string;
  opened: string | null;
  providers: Map<string, string>;
  projects: Map<string, string>;
  statuses: ReadonlyMap<string, Status>;
  prefs: Preferences;
  data: Locations;
}
export function organize({ threads, opened, providers, projects, statuses, prefs, data }: Inputs) {
  const flat: Entry[] = [];
  const byProject = new Map<string, Entry[]>();
  for (const t of threads) {
    if (t.isArchived || (t.isHidden && t.id !== opened)) continue;
    const e = branch(
      't:' + t.id,
      t.displayTitle,
      t.environment?.path ?? '',
      projects.get(t.projectId) ?? t.projectId,
      t.host?.name ?? t.host?.id ?? '',
    );
    e.thread = t;
    e.provider = providers.get(t.providerId) ?? t.providerId;
    e.updated = t.updatedAt;
    e.pin = t.isPinned ? t : undefined;
    e.work = activity(t, statuses.get(t.id));
    e.running = Number(!!e.work);
    e.waiting = Number(t.hasPendingInteraction || t.indicator === 'waiting-for-input');
    flat.push(e);
    const projectEntries = byProject.get(t.projectId) ?? [];
    projectEntries.push(e);
    byProject.set(t.projectId, projectEntries);
  }
  const projectIds = [...byProject.keys()];
  const folderByProject = projectIds.map((projectId) => ({
    projectId,
    roots: layoutFolders(byProject.get(projectId) ?? [], prefs, data, projectId),
  }));
  const folderRoots =
    folderByProject.length > 1
      ? folderByProject.map(({ projectId, roots }) => {
          const group = branch('p:' + projectId, projects.get(projectId) ?? projectId);
          group.children = roots;
          aggregate(group, roots);
          return group;
        })
      : folderByProject.flatMap(({ roots }) => roots);
  const nodes = new Map(flat.map((e) => [e.thread!.id, { ...e, children: [] } as Entry]));
  const roots: Entry[] = [];
  for (const e of nodes.values()) {
    const parent = e.thread?.parentThreadId ? nodes.get(e.thread.parentThreadId) : undefined;
    if (parent) parent.children.push(e);
    else roots.push(e);
  }
  function visit(e: Entry) {
    e.children.forEach(visit);
    aggregate(e, e.children);
    e.children.sort(order);
  }
  roots.forEach(visit);
  const active = flat
    .filter((e) => e.work)
    .sort(
      (a, b) =>
        b.thread!.experimental_statusChangedAt - a.thread!.experimental_statusChangedAt || recent(a, b),
    );
  return {
    Threads: roots.sort(order),
    Folders: folderRoots,
    Active: active,
    flat: flat.sort(recent),
    byId: new Map(flat.map((t) => [t.thread!.id, t])),
  };
}

export interface Row {
  item: Entry;
  depth: number;
  expandable: boolean;
  open: boolean;
  size: number;
  count: number;
  guides: boolean[];
}
export function rowsFor(
  model: ReturnType<typeof organize>,
  view: View,
  query: string,
  open: Set<string>,
  period: Period,
  now: number,
  selected: string | null,
) {
  const rows: Row[] = [];
  const search = query.trim().toLowerCase();
  if (view === 'Active' || search) {
    const source = view === 'Active' ? model.Active : model.flat;
    for (const e of source) {
      if (
        search &&
        ![e.title, e.folder, e.path, e.provider, e.work, e.project, e.machine].some((value) =>
          value?.toLowerCase().includes(search),
        )
      )
        continue;
      rows.push({
        item: e,
        depth: 0,
        expandable: false,
        open: false,
        size: view === 'Active' ? 58 : 50,
        count: 0,
        guides: [],
      });
    }
    return rows;
  }
  const cutoff = period === 'all' ? -Infinity : now - Number(period) * 86_400_000;
  // A branch's updated timestamp rolls up descendants. Count each thread by its own timestamp.
  // An old parent, a pinned thread or the selected row may still be visible as context.
  const counts = new Map<Entry, number>();
  const matches = (e: Entry) => (e.thread && e.thread.updatedAt >= cutoff ? 1 : 0);
  function measure(e: Entry) {
    let total = matches(e);
    let keep = !!(total || e.pin || e.running || e.waiting || e.thread?.id === selected);
    for (const child of e.children) {
      measure(child);
      if (counts.has(child)) {
        keep = true;
        total += counts.get(child)!;
      }
    }
    if (keep) counts.set(e, total);
  }
  model[view].forEach(measure);
  function show(e: Entry, guides: boolean[]) {
    if (!counts.has(e)) return;
    const children = e.children.filter((child) => counts.has(child));
    const expandable = children.length > 0;
    const expanded = expandable && open.has(e.key);
    const size = e.thread
      ? guides.length
        ? 52
        : 56
      : e.key.startsWith('p:')
        ? guides.length
          ? 36
          : 40
        : guides.length
          ? 52
          : 56;
    rows.push({
      item: e,
      depth: guides.length,
      guides,
      expandable,
      open: expanded,
      size,
      count: counts.get(e)! - matches(e),
    });
    if (expanded) children.forEach((c, i) => show(c, [...guides, i < children.length - 1]));
  }
  model[view].forEach((e) => show(e, []));
  return rows;
}

export function pathTo(entries: Entry[], id: string): string[] | null {
  for (const e of entries) {
    if (e.thread?.id === id) return [];
    if (!e.children.length) continue;
    const path = pathTo(e.children, id);
    if (path) return [e.key, ...path];
  }
  return null;
}
