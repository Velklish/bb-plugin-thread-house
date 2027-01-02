import type { PluginSidebarThread } from '@get-bb/plugin-sdk/app';
import type { Repository } from './contracts';

export type Period = '1' | '3' | '7' | 'all';
export type { Repository };

export interface Locations {
  environments: ReadonlyMap<string, Repository | null>;
  assignments: ReadonlyMap<string, Repository>;
  missing?: ReadonlySet<string>;
}

// Use the same placements in the sidebar and the editor. Only confirmed data can be an ancestor source.
export function threadRepositories(threads: ReadonlyMap<string, PluginSidebarThread>, data: Locations) {
  const confirmed = new Map<string, Repository>();
  const inferred = new Map<string, { parent: PluginSidebarThread; repo: Repository }>();
  const resolved = new Set<string>();
  function resolve(t: PluginSidebarThread): Repository | undefined {
    if (resolved.has(t.id)) return confirmed.get(t.id);
    resolved.add(t.id);
    const env = t.environment?.id;
    const parent = t.parentThreadId ? threads.get(t.parentThreadId) : undefined;
    const repo =
      data.assignments.get(t.id) ??
      (env && parent?.environment?.id === env ? resolve(parent) : undefined) ??
      (env ? data.environments.get(env) : undefined);
    if (repo) confirmed.set(t.id, repo);
    return repo ?? undefined;
  }
  for (const t of threads.values()) resolve(t);
  for (const t of threads.values()) {
    const env = t.environment?.id;
    if (confirmed.has(t.id) || (env && !data.missing?.has(env))) continue;
    const visited = new Set([t.id]);
    let id = t.parentThreadId;
    while (id && !visited.has(id)) {
      visited.add(id);
      const parent = threads.get(id);
      if (
        !parent ||
        parent.projectId !== t.projectId ||
        (t.host?.id && parent.host?.id && t.host.id !== parent.host.id)
      )
        break;
      const repo = confirmed.get(id);
      if (repo) {
        if (!t.host?.id || t.host.id === repo.hostId) inferred.set(t.id, { parent, repo });
        break;
      }
      id = parent.parentThreadId;
    }
  }
  return { confirmed, inferred };
}

export interface ThreadNode {
  thread: PluginSidebarThread;
  repository: Repository | null;
  children: ThreadNode[];
  contextOnly: boolean;
  updatedAt: number;
}
export interface RepositoryGroup {
  folderId?: string;
  projectId: string;
  repository: Repository | null;
  repositories: Repository[];
  roots: ThreadNode[];
  count: number;
  updatedAt: number;
}

export function groupedRepository(
  repository: Repository | null,
  links: ReadonlyMap<string, Repository>,
): Repository | null {
  let current = repository;
  const visited = new Set<string>();
  while (current && links.has(current.id)) {
    if (visited.has(current.id)) return repository;
    visited.add(current.id);
    const next = links.get(current.id)!;
    if (next.hostId !== current.hostId) break;
    if (next.id === current.id) return next;
    current = next;
  }
  return current;
}

// A worktree's checkout path can be unrelated to the name of its source folder.
export function repositoryPath(repository: Repository) {
  const prefix = `${repository.hostId}:`;
  const path = repository.id.startsWith(prefix) ? repository.id.slice(prefix.length) : repository.path;
  return path.replace(/[\\/]\.git$/, '');
}

export function repositoryLinks(
  repositories: readonly Repository[],
  overrides: ReadonlyMap<string, Repository> = new Map(),
): Map<string, Repository> {
  const links = new Map(overrides);
  const origins = new Map<string, Repository[]>();
  for (const repository of repositories) {
    if (repository.cloneOf?.hostId === repository.hostId && !overrides.has(repository.id)) {
      links.set(repository.id, repository.cloneOf);
    }
    if (!repository.origin) continue;
    const key = JSON.stringify([repository.hostId, repository.origin]);
    const clones = origins.get(key) ?? [];
    clones.push(repository);
    origins.set(key, clones);
  }
  for (const clones of origins.values()) {
    const label = clones[0].origin!.split('/').at(-1)!;
    clones.sort(
      (a, b) =>
        Number(b.label === label) - Number(a.label === label) ||
        repositoryPath(a).length - repositoryPath(b).length ||
        a.id.localeCompare(b.id),
    );
    const selected =
      clones.flatMap((clone) => {
        const override = overrides.get(clone.id);
        if (!override || override.id === clone.id) return [];
        const destination = groupedRepository(override, overrides)!;
        return clones.filter((candidate) => candidate.id === destination.id);
      })[0] ?? clones[0];
    const target = { ...selected, label };
    for (const clone of clones) {
      if (overrides.has(clone.id)) continue;
      const destination = groupedRepository(target, links)!;
      links.set(clone.id, destination.id === clone.id ? { ...clone, label } : target);
    }
  }
  return links;
}

export function buildGroups(
  threads: readonly PluginSidebarThread[],
  environments: ReadonlyMap<string, Repository | null>,
  assignments: ReadonlyMap<string, Repository>,
  period: Period,
  now: number,
  groupWith: ReadonlyMap<string, Repository> = new Map(),
  placements: ReadonlyMap<string, { folderId: string; repository: Repository | null }> = new Map(),
  activeThreadId: string | null = null,
): RepositoryGroup[] {
  const visible = new Map(
    threads.filter((t) => !t.isHidden || t.id === activeThreadId).map((t) => [t.id, t]),
  );
  const cutoff = period === 'all' ? -Infinity : now - Number(period) * 86_400_000;
  const matching = new Set(
    [...visible.values()].filter((t) => t.updatedAt >= cutoff || t.id === activeThreadId).map((t) => t.id),
  );
  const included = new Set(matching);
  for (const id of matching) {
    let parent = visible.get(id)?.parentThreadId;
    while (parent && visible.has(parent) && !included.has(parent)) {
      included.add(parent);
      parent = visible.get(parent)!.parentThreadId;
    }
  }
  const nodes = new Map<string, ThreadNode>();
  for (const id of included) {
    const t = visible.get(id)!;
    nodes.set(id, {
      thread: t,
      repository: null,
      children: [],
      contextOnly: !matching.has(id),
      updatedAt: t.updatedAt,
    });
  }
  const roots: ThreadNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.thread.parentThreadId ? nodes.get(node.thread.parentThreadId) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  const compare = (a: ThreadNode, b: ThreadNode) =>
    b.updatedAt - a.updatedAt || a.thread.id.localeCompare(b.thread.id);
  const groupKey = (node: ThreadNode) =>
    placements.get(node.thread.id)?.folderId ??
    JSON.stringify([node.thread.projectId, groupedRepository(node.repository, groupWith)?.id ?? null]);
  const groups = new Map<string, RepositoryGroup>();
  function resolve(node: ThreadNode, parent?: ThreadNode): void {
    const envId = node.thread.environment?.id;
    const discovered =
      parent && envId === parent.thread.environment?.id
        ? parent.repository
        : envId
          ? (environments.get(envId) ?? null)
          : null;
    node.repository = assignments.get(node.thread.id) ?? discovered;
    const key = groupKey(node);
    let group = groups.get(key);
    if (!group) {
      const placement = placements.get(node.thread.id);
      group = {
        folderId: placement?.folderId,
        projectId: node.thread.projectId,
        repository: placement ? placement.repository : groupedRepository(node.repository, groupWith),
        repositories: [],
        roots: [],
        count: 0,
        updatedAt: -Infinity,
      };
      groups.set(key, group);
    }
    if (node.repository && !group.repositories.some((r) => r.id === node.repository!.id))
      group.repositories.push(node.repository);
    group.count++;
    group.updatedAt = Math.max(group.updatedAt, node.thread.updatedAt);
    for (const child of node.children) resolve(child, node);
  }
  for (const root of roots) resolve(root);
  function project(node: ThreadNode, key: string): ThreadNode | null {
    const children = node.children
      .flatMap((child) => {
        const projected = project(child, key);
        return projected ? [projected] : [];
      })
      .sort(compare);
    const belongs = groupKey(node) === key;
    if (!belongs && !children.length) return null;
    return {
      ...node,
      children,
      contextOnly: node.contextOnly || !belongs,
      updatedAt: Math.max(
        belongs ? node.thread.updatedAt : -Infinity,
        ...children.map((child) => child.updatedAt),
      ),
    };
  }
  for (const [key, group] of groups) {
    group.roots = roots
      .flatMap((root) => {
        const projected = project(root, key);
        return projected ? [projected] : [];
      })
      .sort(compare);
  }
  return [...groups.values()].sort((a, b) => b.updatedAt - a.updatedAt);
}
