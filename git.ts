import { execFile } from 'node:child_process';
import { realpath, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { z } from 'zod';
import type { probeSchema } from './contracts';

const run = promisify(execFile);
export function normalizeOrigin(value: string): string | undefined {
  let host: string, path: string;
  try {
    if (value.includes('://')) {
      const url = new URL(value);
      if (!['https:', 'http:', 'ssh:', 'git:'].includes(url.protocol) || !url.hostname) return;
      const defaultPort = { 'https:': '443', 'http:': '80', 'ssh:': '22', 'git:': '9418' }[url.protocol];
      host = url.hostname.toLowerCase() + (url.port && url.port !== defaultPort ? `:${url.port}` : '');
      path = url.pathname;
    } else {
      const scp = /^(?:[^@/]+@)?([^/:]+):(.+)$/.exec(value);
      if (!scp || value.includes('\\')) return;
      host = scp[1].toLowerCase();
      path = scp[2];
    }
    path = path.replace(/^\/+|\/+$/g, '').replace(/\.git$/, '');
    return path ? `${host}/${path}` : undefined;
  } catch {
    return;
  }
}
// Read local Git metadata only. Never fetch, expand URL rewrites or return an origin URL.
function localOrigin(root: string, value: string) {
  if (/^file:\/\//i.test(value)) {
    try {
      const url = new URL(value);
      if (url.hostname) return;
      value = fileURLToPath(url);
    } catch {
      return;
    }
  }
  if (/^[\\/]{2}/.test(value)) return;
  if (isAbsolute(value)) return value;
  if (/^\.\.?[\\/]/.test(value)) return resolve(root, value);
}

type Probe = z.infer<typeof probeSchema>;
async function inspect(path: string, signal?: AbortSignal): Promise<Probe & { next?: string }> {
  const empty = { path, root: null, commonDir: null, error: null };
  if (!isAbsolute(path)) return { ...empty, error: 'Repository path must be absolute.' };
  try {
    const options = { signal, timeout: 8000, maxBuffer: 65_536, encoding: 'utf8' as const };
    const [commonDir, root] = await Promise.all(
      ['--git-common-dir', '--show-toplevel'].map(async (flag) => {
        const { stdout } = await run(
          'git',
          ['-C', path, 'rev-parse', '--path-format=absolute', flag],
          options,
        );
        return realpath(stdout.replace(process.platform === 'win32' ? /\r?\n$/ : /\n$/, ''));
      }),
    );
    const commonName = basename(commonDir);
    const label = commonName === '.git' ? basename(dirname(commonDir)) : commonName.replace(/\.git$/, '');
    let origin: string | undefined, next: string | undefined;
    try {
      const result = await run(
        'git',
        ['--git-dir', commonDir, 'config', '--get', 'remote.origin.url'],
        options,
      );
      const value = result.stdout.trim();
      origin = normalizeOrigin(value);
      if (!origin) next = localOrigin(root, value);
    } catch (cause) {
      if (signal?.aborted || (cause as { code?: number }).code !== 1) throw cause;
    }
    return { path, root, commonDir, label, ...(origin ? { origin } : {}), next, error: null };
  } catch (cause) {
    if (signal?.aborted) throw cause;
    const error = cause as Error & { stderr?: string; killed?: boolean };
    if (error.killed) return { ...empty, error: 'Git probe timed out after 8 seconds.' };
    if (error.stderr?.includes('not a git repository')) return empty;
    try {
      await stat(path);
    } catch (statError) {
      if ((statError as NodeJS.ErrnoException).code === 'ENOENT')
        return { ...empty, error: error.stderr?.trim() || error.message, missing: true };
    }
    return { ...empty, error: error.stderr?.trim() || error.message };
  }
}

export async function probeRepository(path: string, signal?: AbortSignal): Promise<Probe> {
  const { next, ...checkout } = await inspect(path, signal);
  if (!checkout.commonDir || !next) return checkout;
  const seen = new Set([checkout.commonDir]);
  let current = next;
  while (seen.size < 16) {
    signal?.throwIfAborted();
    const root = await realpath(basename(current) === '.git' ? dirname(current) : current).catch(() => null);
    if (!root) break;
    const source = await inspect(root, signal);
    // A vanished origin or a plain subdirectory must never resolve to the enclosing repository.
    if (source.root !== root || !source.commonDir || !source.label || seen.has(source.commonDir)) break;
    if (!source.next) {
      checkout.cloneOf = { root, commonDir: source.commonDir, label: source.label };
      break;
    }
    seen.add(source.commonDir);
    current = source.next;
  }
  return checkout;
}
