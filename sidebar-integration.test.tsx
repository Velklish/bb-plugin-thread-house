// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent } from '@testing-library/react';
import { loadPluginApp, renderSlot } from '@get-bb/plugin-sdk/testing/app';
import app from './app';
import { repository, thread } from './test-fixtures';

afterEach(() => vi.unstubAllGlobals());

it('opens the new views from the existing provider and returns from folder management', async () => {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  const plugin = await loadPluginApp(async () => app);
  expect(plugin.threadLists.map((slot) => slot.id)).toEqual(['repositories']);
  const host = document.createElement('div');
  Object.defineProperty(host, 'clientWidth', { value: 250 });
  const slot = renderSlot(
    plugin.threadLists[0],
    {
      activeThreadId: 'active',
      activeProjectId: 'workspace',
      isCompactViewport: true,
      experimental_scrollElement: host,
      onNavigate: vi.fn(),
    },
    {
      settings: { project: 'workspace' },
      sidebarThreads: {
        status: 'ready',
        projects: [],
        sections: [],
        threads: [thread('active', { updatedAt: Date.now(), status: 'active' })],
      },
      rpc: {
        state: () => ({ environments: [{ environmentId: 'env', repository, error: null }], assignments: [] }),
      },
    },
  );
  try {
    await slot.findAllByText('active');
    const folders = slot.queryByRole('button', { name: 'Folders' });
    expect(folders !== null).toBe(true);
    fireEvent.click(folders!);
    expect(slot.getByLabelText('Search threads and folders').getAttribute('placeholder')).toBe('Search');
    fireEvent.click(slot.getByLabelText('Manage folders'));
    await slot.findByLabelText('Sidebar actions');
    fireEvent.click(slot.getByLabelText('Back to Folders'));
    expect((await slot.findByRole('button', { name: 'Folders' })).getAttribute('aria-pressed')).toBe('true');
    expect(slot.inspection.navigateCalls).toEqual([]);
  } finally {
    slot.lifecycle.unmount();
  }
});
