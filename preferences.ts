import { z } from 'zod';
import { groupedRepository, type Repository, type RepositoryGroup, type ThreadNode } from './model';

export const sortModes = [
  { value: 'updated', label: 'Updated' },
  { value: 'created', label: 'Created' },
  { value: 'title', label: 'Title' },
  { value: 'pinned', label: 'Pinned first' },
  { value: 'manual', label: 'Manual' },
] as const;
export type SortMode = (typeof sortModes)[number]['value'];
const repository = z.object({
  id: z.string(),
  hostId: z.string(),
  label: z.string(),
  path: z.string(),
  origin: z.string().optional(),
});
const schema = z.object({
  period: z.enum(['1', '3', '7', 'all']).default('all'),
  collapsed: z.array(z.string()).default([]),
  folderPins: z.array(z.string()).default([]),
  folderOrder: z.record(z.string(), z.array(z.string())).default({}),
  folderSort: z.record(z.string(), z.enum(['updated', 'created', 'title', 'pinned', 'manual'])).default({}),
  threadOrder: z.record(z.string(), z.array(z.string())).default({}),
  groupWith: z.record(z.string(), repository).default({}),
  customFolders: z.record(z.string(), z.object({ projectId: z.string(), label: z.string() })).default({}),
  folderParents: z.record(z.string(), z.string()).default({}),
  threadFolders: z.record(z.string(), z.string()).default({}),
  folderRepositories: z.record(z.string(), repository).default({}),
  smartExpanded: z.array(z.enum(['input', 'recent'])).default(['input']),
});
export type Preferences = z.infer<typeof schema>;
export const STORAGE_KEY = 'thread-house:preferences';
export const folderKey = (group: RepositoryGroup) =>
  group.folderId ?? JSON.stringify([group.projectId, group.repository?.id ?? null]);
export const folderScope = (projectId: string, parentId: string | null) =>
  parentId ? JSON.stringify([projectId, parentId]) : projectId;
export const siblingKey = (folder: string, parentId: string | null) => JSON.stringify([folder, parentId]);

export function effectiveFolderId(
  id: string,
  preferences: Preferences,
  links: ReadonlyMap<string, Repository> = new Map(Object.entries(preferences.groupWith)),
): string {
  if (preferences.customFolders[id]) return id;
  try {
    const [projectId, repositoryId] = JSON.parse(id);
    const target = links.get(repositoryId);
    if (target) return JSON.stringify([projectId, groupedRepository(target, links)!.id]);
  } catch {
    /* Non-repository folder keys are returned as-is. */
  }
  return id;
}

export function parsePreferences(value: unknown): Preferences {
  const parsed = schema.safeParse(value ?? {});
  if (parsed.success) return parsed.data;
  // One unreadable field must not discard the rest of the saved layout.
  const source = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  return schema.parse(
    Object.fromEntries(
      Object.entries(schema.shape).flatMap(([key, field]) => {
        const result = field.safeParse(source[key]);
        return result.success ? [[key, result.data]] : [];
      }),
    ),
  );
}
export function readPreferences(storageKey = STORAGE_KEY): Preferences {
  try {
    return parsePreferences(JSON.parse(localStorage.getItem(storageKey) ?? 'null'));
  } catch {
    return parsePreferences(null);
  }
}

// Entries missing from a saved order appeared after it, so they stay ahead of it like in the newest-first views.
export function rank(order: readonly string[], id: string) {
  return order.indexOf(id);
}
// A thread without its own location follows the nearest ancestor that has one.
export function threadFolderTarget(
  thread: ThreadNode['thread'],
  threads: ReadonlyMap<string, ThreadNode['thread']>,
  preferences: Preferences,
): string | undefined {
  const visited = new Set<string>();
  for (
    let current: ThreadNode['thread'] | undefined = thread;
    current && !visited.has(current.id);
    current = current.parentThreadId ? threads.get(current.parentThreadId) : undefined
  ) {
    visited.add(current.id);
    const target = preferences.threadFolders[current.id];
    if (target) return target;
  }
}
export function comparePins(a: ThreadNode['thread'], b: ThreadNode['thread']) {
  return (
    Number(b.isPinned) - Number(a.isPinned) ||
    (a.isPinned && b.isPinned
      ? Number(b.pinSortKey !== null) - Number(a.pinSortKey !== null) ||
        (a.pinSortKey && b.pinSortKey
          ? a.pinSortKey < b.pinSortKey
            ? -1
            : Number(a.pinSortKey > b.pinSortKey)
          : (b.pinnedAt ?? 0) - (a.pinnedAt ?? 0))
      : 0)
  );
}
export function orderedTree(
  nodes: readonly ThreadNode[],
  folder: string,
  preferences: Preferences,
  parentId: string | null = null,
): ThreadNode[] {
  const mode = preferences.folderSort[folder] ?? 'updated';
  const order = preferences.threadOrder[siblingKey(folder, parentId)] ?? [];
  return nodes
    .map((node) => ({ ...node, children: orderedTree(node.children, folder, preferences, node.thread.id) }))
    .sort((a, b) => {
      let result = 0;
      if (mode === 'manual') result = rank(order, a.thread.id) - rank(order, b.thread.id);
      if (mode === 'created') result = b.thread.createdAt - a.thread.createdAt;
      if (mode === 'title') result = a.thread.displayTitle.localeCompare(b.thread.displayTitle);
      if (mode === 'pinned') result = comparePins(a.thread, b.thread);
      return result || b.updatedAt - a.updatedAt || a.thread.id.localeCompare(b.thread.id);
    });
}

// Keep entries hidden by the activity filter when moving a visible sibling. Unsaved siblings are shown ahead of the saved order and are saved there.
export function moveOrder(
  stored: readonly string[],
  visible: readonly string[],
  id: string,
  target: string,
  after = false,
): string[] {
  if (id === target || !visible.includes(id) || !visible.includes(target)) return [...stored];
  const order = [...visible.filter((value) => !stored.includes(value)), ...stored].filter(
    (value) => value !== id,
  );
  order.splice(order.indexOf(target) + Number(after), 0, id);
  return order;
}

// Only the root needs a placement. Clean up copies written by earlier versions, but stop at independently placed branches.
export function placeThread(
  preferences: Preferences,
  threads: ReadonlyMap<string, ThreadNode['thread']>,
  id: string,
  folder?: string,
  repository?: Repository | null,
): Preferences {
  const root = threads.get(id);
  if (!root) return preferences;
  const previous = threadFolderTarget(root, threads, preferences);
  const threadFolders = { ...preferences.threadFolders };
  const pending = new Set([id]);
  for (const parent of pending)
    for (const child of threads.values()) {
      if (child.parentThreadId !== parent || pending.has(child.id)) continue;
      const own = preferences.threadFolders[child.id];
      if (own && own !== previous) continue;
      delete threadFolders[child.id];
      pending.add(child.id);
    }
  if (folder) threadFolders[id] = folder;
  else delete threadFolders[id];
  return {
    ...preferences,
    threadFolders,
    folderRepositories:
      folder && repository
        ? { ...preferences.folderRepositories, [folder]: repository }
        : preferences.folderRepositories,
  };
}
