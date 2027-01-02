import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  useRealtime,
  useRpc,
  useRealtimeConnectionState,
  type PluginSidebarThread,
} from '@get-bb/plugin-sdk/app';
import type { Locations } from './model';
import type { rpcContract } from './contracts';
import { isTransientFailure } from './network';

export function useLocations(threads: readonly PluginSidebarThread[], project: string) {
  const rpc = useRpc<typeof rpcContract>();
  const connected = useRealtimeConnectionState() === 'connected';
  const [data, setData] = useState<Locations>({ environments: new Map(), assignments: new Map() });
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const seen = useRef(new Set<string>());
  const paths = useRef(new Map<string, string | null>());
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  useRealtime(
    'changed',
    useCallback(
      (event: unknown) => {
        const { threadId, environmentId } = event as { threadId?: string; environmentId?: string };
        if (threadId) seen.current.delete(threadId);
        if (environmentId) paths.current.delete(environmentId);
        retry();
      },
      [retry],
    ),
  );

  // Status changes must not restart a scan of all threads. The sidebar is keyed by project.
  const key = useMemo(
    () =>
      JSON.stringify(
        threads
          .filter((t) => t.projectId === project)
          .map((t) => [t.id, t.environment?.id ?? null, t.environment?.path ?? null])
          .sort(([a], [b]) => (a ?? '').localeCompare(b ?? '')),
      ),
    [threads, project],
  );
  useEffect(() => {
    if (!project) {
      seen.current.clear();
      paths.current.clear();
      return;
    }
    if (!connected) {
      seen.current.clear();
      paths.current.clear();
      return;
    }
    const entries = JSON.parse(key) as [string, string | null, string | null][];
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function read(round = 0) {
      const ids = entries.map(([id]) => id).filter((id) => !seen.current.has(id));
      const envs = new Map<string, string | null>();
      for (const [, env, path] of entries) if (env && paths.current.get(env) !== path) envs.set(env, path);
      const envIds = [...envs.keys()];
      let failure: string | null = null;
      try {
        for (let i = 0; i < Math.max(ids.length, envIds.length); i += 200) {
          const threadIds = ids.slice(i, i + 200),
            environmentIds = envIds.slice(i, i + 200);
          const result = await rpc.call('state', { threadIds, environmentIds });
          if (cancelled) return;
          for (const id of threadIds) seen.current.add(id);
          for (const row of result.environments) {
            if (row.error) failure ??= row.error;
            else paths.current.set(row.environmentId, envs.get(row.environmentId) ?? null);
          }
          setData((previous) => {
            const environments = new Map(previous.environments),
              assignments = new Map(previous.assignments);
            const missing = new Set(previous.missing);
            for (const row of result.environments)
              if (!row.error) {
                environments.set(row.environmentId, row.repository);
                if (row.missing) missing.add(row.environmentId);
                else missing.delete(row.environmentId);
              }
            for (const id of threadIds) assignments.delete(id);
            for (const row of result.assignments) assignments.set(row.threadId, row.repository);
            return { environments, assignments, missing };
          });
        }
      } catch (e) {
        failure = e instanceof Error ? e.message : String(e);
      }
      if (cancelled) return;
      if (failure && isTransientFailure(failure) && round < 2) {
        timer = setTimeout(() => void read(round + 1), round ? 750 : 250);
      } else setError(failure);
    }
    void read();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key, project, rpc, connected, attempt]);
  return { data, error, connected, retry };
}
