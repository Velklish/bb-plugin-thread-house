import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import {
  experimental_Icon as Icon,
  experimental_ThreadStatusGlyph as Glyph,
  experimental_ThreadActionsMenu as ThreadMenu,
  experimental_ThreadActionsContextMenu as ContextMenu,
  experimental_useSidebarThreads,
  experimental_useSidebarThreadSplit,
  experimental_useProviders,
  experimental_resolveThreadStatus,
  ThreadTitle,
  experimental_ThreadTitleText as TitleText,
  useBbNavigate,
  useSidebarThreadDraft,
  useSidebarThreadRowStatuses,
  useSidebarThreadShortcut,
  type PluginThreadListProps,
  type PluginSidebarThreadRowStatus,
} from '@get-bb/plugin-sdk/app';
import { organize, pathTo, rowsFor, type Entry, type Row, type View } from './sidebar';
import { readPreferences, STORAGE_KEY } from './preferences';
import type { Period } from './model';
import { useLocations } from './use-locations';
import './sidebar.css';

const tabs: View[] = ['Threads', 'Folders', 'Active'];
const periods = { '1': 'Last 24 hours', '3': 'Last 3 days', '7': 'Last 7 days', all: 'All' };
const safeView = (value: string | null, fallback: View = 'Active') =>
  tabs.find((tab) => tab === value) ?? fallback;
const empty = new Set<string>();

const marks = {
  pulse: 'M2 12h5l3-8 4 16 3-8h5',
  terminal: 'm4 6 6 6-6 6m9 0h7',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  collapse: 'm6 3 6 6 6-6M6 21l6-6 6 6',
  expand: 'm6 9 6-6 6 6M6 15l6 6 6-6',
  chat: 'M4 16a9 9 0 1 1 4 4l-5 1z',
};
function Mark({ type }: { type: keyof typeof marks }) {
  return (
    <svg
      className={'thp-' + type}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      width={16}
      height={16}
      aria-hidden
    >
      <path d={marks[type]} />
    </svg>
  );
}

function Summary({ item }: { item: Entry }) {
  if (item.waiting)
    return (
      <span
        className="thp-needs"
        title={item.waiting + ' waiting for input'}
        aria-label={item.waiting + ' waiting for input'}
      >
        <Glyph indicator="waiting-for-input" size="compact" />
      </span>
    );
  if (item.running)
    return (
      <span title={item.running + ' running'} aria-label={item.running + ' running'}>
        <Mark type="pulse" />
      </span>
    );
  return null;
}
interface RowProps {
  row: Row;
  active: boolean;
  tree: boolean;
  period: Period;
  current: boolean;
  search: boolean;
  tabIndex: number;
  status?: PluginSidebarThreadRowStatus;
  toggle: () => void;
  onNavigate: () => void;
  clear: () => void;
  reveal: () => void;
}
function Count({ row, period }: { row: Row; period: Period }) {
  const noun = (row.item.thread ? 'nested ' : '') + (row.count === 1 ? 'thread' : 'threads');
  const label =
    row.count +
    ' ' +
    noun +
    (period === 'all' ? ' · All time' : ' updated in the ' + periods[period].toLowerCase());
  return (
    <span className="thp-count" title={label} aria-label={label}>
      {row.count}
    </span>
  );
}
function ConversationTitle({ item }: { item: Entry }) {
  const { title, titleFallback } = item.thread!;
  const mentions = /@(thread|project|section):/.test(title || titleFallback || '');
  const raw = mentions ? title || titleFallback || item.title : item.title;
  const ticket = /^([A-Z][A-Z0-9]+-\d+(?:\.\d+)*)\s+[—–-]\s+(.+)$/u.exec(raw);
  const text = ticket?.[2] ?? raw;
  return (
    <span className="thp-title thp-wrap" data-wrap={item.key}>
      {ticket && <span className="thp-ticket">{ticket[1]} </span>}
      {mentions ? <TitleText title={text} inline /> : text}
    </span>
  );
}
function Guides({ guides }: { guides: boolean[] }) {
  const levels = guides.slice(-6);
  return (
    <div className="thp-guides" aria-hidden>
      {levels.map((continues, i) => {
        const last = i === levels.length - 1;
        if (!continues && !last) return null;
        return (
          <span
            key={i}
            style={{ '--level': i } as CSSProperties}
            className={(last ? 'thp-elbow' : '') + (continues ? '' : ' thp-end')}
          />
        );
      })}
    </div>
  );
}
function treeLine(row: Row) {
  return ' thp-tree-line' + (row.expandable ? ' thp-parent' : '') + (row.depth ? ' thp-child' : ' thp-root');
}
function ThreadLine({
  row,
  active,
  tree,
  period,
  current,
  tabIndex,
  status,
  search,
  toggle,
  onNavigate,
  clear,
  reveal,
}: RowProps) {
  const { item, expandable, open, depth } = row,
    t = item.thread!;
  const navigate = useBbNavigate();
  const { splitProps } = experimental_useSidebarThreadSplit(t.id);
  const draft = useSidebarThreadDraft(t.id);
  const shortcut = useSidebarThreadShortcut(t.id);
  const own = experimental_resolveThreadStatus({
    thread: t,
    hiddenThreads: [],
    rowStatus: status ?? null,
    hasUnsubmittedDraft: draft.hasUnsubmittedDraft,
  });
  const waiting = t.hasPendingInteraction || t.indicator === 'waiting-for-input';
  const rollup = expandable && !open && !waiting && (item.waiting > 0 || (!item.work && item.running > 0));
  const subtitle = [item.project, item.machine, active ? item.provider : null, item.folder]
    .filter(Boolean)
    .join(' · ');
  return (
    <ContextMenu thread={t}>
      <div
        className={
          'thp-line' +
          (current ? ' is-current' : '') +
          (active ? ' is-active' : '') +
          (search ? ' is-search' : '') +
          (tree ? treeLine(row) : '')
        }
        role="treeitem"
        aria-level={depth + 1}
        aria-expanded={expandable ? open : undefined}
        data-thread={t.id}
      >
        {expandable ? (
          <button
            className="thp-tool"
            tabIndex={tabIndex}
            onClick={toggle}
            aria-label={(open ? 'Collapse ' : 'Expand ') + item.title}
          >
            <Icon name={open ? 'ChevronDown' : 'ChevronRight'} />
          </button>
        ) : tree ? (
          <span aria-hidden className="thp-space">
            {!depth && <Mark type="chat" />}
          </span>
        ) : null}
        <a
          {...splitProps}
          className="thp-link"
          data-primary=""
          href={t.href}
          tabIndex={tabIndex}
          data-sidebar-thread-shortcut-target=""
          data-sidebar-thread-id={t.id}
          title={[item.title, item.provider, item.path, item.folderHint, active ? item.work : own.label]
            .filter(Boolean)
            .join('\n')}
          // oxlint-disable-next-line jsx-a11y/role-supports-aria-props -- aria-description is global in ARIA 1.3.
          aria-description={item.folderHint}
          aria-current={current ? 'page' : undefined}
          aria-keyshortcuts={shortcut?.ariaKeyshortcuts}
          onClick={(event) => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
              return;
            event.preventDefault();
            if (search) clear();
            navigate.toThread(t.id);
            onNavigate();
          }}
        >
          {active && (
            <span className="thp-signal" role="img" aria-label={item.work ?? 'Running'}>
              <Mark type={item.work === 'Background' ? 'terminal' : 'pulse'} />
            </span>
          )}
          <span className="thp-text">
            {tree ? (
              <ConversationTitle item={item} />
            ) : (
              <span className="thp-title">
                <ThreadTitle threadId={t.id} />
              </span>
            )}
            {subtitle && (
              <span className="thp-sub">
                <span>{subtitle}</span>
                {active && item.work !== 'Running' && <span className="thp-kind">{item.work}</span>}
              </span>
            )}
          </span>
          {!active && t.isPinned && <Icon name="Pin" className="thp-pin" />}
          {!active &&
            (rollup ? (
              <Summary item={item} />
            ) : (
              <Glyph
                indicator={waiting ? 'waiting-for-input' : own.indicator}
                rowStatus={own.rowStatus}
                size="compact"
              />
            ))}
          {!active && expandable && <Count row={row} period={period} />}
          {shortcut && <kbd>{shortcut.label}</kbd>}
        </a>
        {active ? (
          <button
            className="thp-tool thp-action"
            title="Show in Threads"
            aria-label={'Show in Threads · ' + item.title}
            tabIndex={tabIndex}
            onClick={reveal}
          >
            <Mark type="arrow" />
          </button>
        ) : (
          <ThreadMenu
            thread={t}
            trigger={(p) => (
              <button
                {...p}
                className={p.className + ' thp-tool thp-action'}
                aria-label={'Actions for ' + item.title}
                tabIndex={tabIndex}
              >
                <Icon name="MoreHorizontal" />
              </button>
            )}
          />
        )}
      </div>
    </ContextMenu>
  );
}

function FolderLine({ row, period, tabIndex, toggle }: RowProps) {
  const { item, expandable, open, depth } = row;
  return (
    <button
      data-primary=""
      role="treeitem"
      aria-level={depth + 1}
      tabIndex={tabIndex}
      className={'thp-line thp-group' + treeLine(row)}
      title={item.path || item.title}
      aria-expanded={expandable ? open : undefined}
      onClick={expandable ? toggle : undefined}
    >
      <span className="thp-space" aria-hidden>
        {expandable && <Icon name={open ? 'ChevronDown' : 'ChevronRight'} />}
      </span>
      <span className="thp-link">
        <span className="thp-title thp-wrap" data-wrap={item.key}>
          {item.title}
        </span>
        {!open && <Summary item={item} />}
        <Count row={row} period={period} />
      </span>
    </button>
  );
}

export function Sidebar(props: PluginThreadListProps & { project: string | null; onManage: () => void }) {
  const { project, activeThreadId: current, experimental_scrollElement: host } = props;
  const { threads, projects, status } = experimental_useSidebarThreads();
  const statuses = useSidebarThreadRowStatuses();
  const { providers } = experimental_useProviders();
  const navigate = useBbNavigate();
  const prefs = useMemo(() => readPreferences(STORAGE_KEY + ':' + project), [project]);
  const key = 'thread-house:view:' + project;
  const [view, setView] = useState<View>(() => {
    try {
      return safeView(
        localStorage.getItem(key) ?? localStorage.getItem('thread-house-preview:view:' + project),
        project ? 'Active' : 'Threads',
      );
    } catch {
      return project ? 'Active' : 'Threads';
    }
  });
  const periodKey = 'thread-house:period:' + project;
  const [period, setPeriod] = useState<Period>(() => {
    try {
      const saved =
        localStorage.getItem(periodKey) ?? localStorage.getItem('thread-house-preview:period:' + project);
      if (saved && Object.hasOwn(periods, saved)) return saved as Period;
    } catch {
      /* Local storage may be unavailable. */
    }
    return '1';
  });
  const [now, setNow] = useState(Date.now);
  const [search, setSearch] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const query = search.trim();
  const [opened, setOpened] = useState<Record<View, Set<string>>>({
    Threads: new Set(),
    Folders: new Set(),
    Active: empty,
  });
  const [focus, setFocus] = useState<string | null>(null);
  const focusNext = useRef<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({
    top: host.scrollTop,
    height: host.clientHeight || 650,
    width: host.clientWidth,
  });
  const [wrapped, setWrapped] = useState(new Set<string>());
  const visible = useMemo(
    () => threads.filter((t) => !t.isArchived && (!t.isHidden || t.id === current)),
    [threads, current],
  );
  const { data, error, connected, retry } = useLocations(visible, project ?? '');
  const model = useMemo(
    () =>
      organize({
        threads: visible,
        enabled: project ?? '',
        opened: current,
        prefs,
        data,
        statuses,
        projects: new Map(projects.map((p) => [p.id, p.name])),
        providers: new Map(providers.map((p) => [p.id, p.displayName])),
      }),
    [visible, project, current, prefs, data, statuses, projects, providers],
  );
  const chosen = current ? model.byId.get(current) : null;
  const active = view === 'Active';
  const tree = !active && !query;
  const open = opened[view];
  const rows = useMemo(
    () => rowsFor(model, view, query, open, period, now, current),
    [model, view, query, open, period, now, current],
  );
  const { positions, height } = useMemo(() => {
    let top = 0;
    const positions = [];
    for (const [index, row] of rows.entries()) {
      const separate = tree && index > 0 && !row.depth && (rows[index - 1].depth > 0 || row.open);
      const size = row.size + (tree && wrapped.has(row.item.key) ? 18 : 0) + (separate ? 13 : 0);
      const position = { row, index, top, size, separate };
      top += size;
      positions.push(position);
    }
    return { positions, height: top };
  }, [rows, tree, wrapped]);
  const windowRows = positions.filter(
    (p) => p.top + p.size > viewport.top - 225 && p.top < viewport.top + viewport.height + 225,
  );
  const tabKey = windowRows.some((p) => p.row.item.key === focus)
    ? focus
    : (windowRows.find((p) => p.top >= viewport.top)?.row.item.key ?? windowRows[0]?.row.item.key);
  const selectionPath = current && !query ? pathTo(model[view], current) : null;
  const pathKey = JSON.stringify(selectionPath);
  const revealKey = useRef<string | null>(null);
  const revealed = useRef<string | null>(null);
  function scroll(top: number) {
    setScrollTop(host, top);
    setViewport((old) => ({ ...old, top: host.scrollTop }));
  }
  function show(view: View, id?: string) {
    setSearch('');
    setFocus(null);
    setView(view);
    if (id && id !== current) {
      navigate.toThread(id);
      props.onNavigate();
    }
    if (id) revealKey.current = 't:' + id;
    try {
      localStorage.setItem(key, view);
    } catch {
      /* A private window may have no storage. */
    }
    scroll(0);
  }
  function filter(value: string) {
    setSearch(value);
    setFocus(null);
    scroll(0);
  }
  function updatePeriod(value: Period) {
    setPeriod(value);
    setNow(Date.now());
    scroll(0);
    try {
      localStorage.setItem(periodKey, value);
    } catch {
      /* Keep the choice in memory. */
    }
  }
  function expand(id: string) {
    const changed = new Set(open);
    if (changed.has(id)) changed.delete(id);
    else changed.add(id);
    setOpened({ ...opened, [view]: changed });
  }
  function scrollInto(index: number, center = false) {
    const p = positions[index];
    if (!p) return;
    const available = Math.max(
      64,
      (host.clientHeight || viewport.height) -
        (bar.current?.offsetHeight ?? 100) -
        (active || query ? 0 : 44),
    );
    if (center) scroll(p.top - Math.max(0, available - p.size) * 0.4);
    else if (p.top < host.scrollTop) scroll(p.top);
    else if (p.top + p.size > host.scrollTop + available) scroll(p.top + p.size - available);
  }
  function focusAt(index: number) {
    const target = positions[index];
    if (!target) return;
    focusNext.current = target.row.item.key;
    setFocus(target.row.item.key);
    scrollInto(index);
  }
  useLayoutEffect(() => {
    const sync = () =>
      setViewport((prev) => {
        const top = host.scrollTop,
          height = host.clientHeight || 650,
          width = host.clientWidth;
        return top === prev.top && height === prev.height && width === prev.width
          ? prev
          : { top, height, width };
      });
    sync();
    host.addEventListener('scroll', sync, { passive: true });
    const observer = new ResizeObserver(sync);
    observer.observe(host);
    return () => {
      host.removeEventListener('scroll', sync);
      observer.disconnect();
    };
  }, [host]);
  // Only measure mounted titles. Their width depends on the sidebar, nesting, badges and BB shortcuts.
  // Mounted titles can change size on any commit.
  // oxlint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (!tree || !list.current) return;
    let next: Set<string> | undefined;
    for (const title of Array.from(list.current.querySelectorAll<HTMLElement>('[data-wrap]'))) {
      const id = title.dataset.wrap!;
      const tall = title.offsetHeight > 25;
      if (wrapped.has(id) === tall) continue;
      next ??= new Set(wrapped);
      if (tall) next.add(id);
      else next.delete(id);
    }
    if (next) setWrapped(next);
  });
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);
  useLayoutEffect(() => {
    if (!current || query || pathKey === 'null') return;
    const path = JSON.parse(pathKey) as string[];
    if (path.length) setOpened((prev) => ({ ...prev, [view]: new Set([...prev[view], ...path]) }));
    revealed.current = 't:' + current;
  }, [view, current, pathKey, query]);
  // Pending focus is consumed when its virtual row mounts.
  // oxlint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const target = revealKey.current ?? revealed.current;
    if (target) {
      const index = positions.findIndex((p) => p.row.item.key === target);
      if (index !== -1) {
        scrollInto(index, true);
        if (revealKey.current) {
          focusNext.current = target;
          setFocus(target);
        }
        revealKey.current = null;
        revealed.current = null;
      }
    }
    if (focusNext.current && list.current) {
      const match = Array.from(list.current.querySelectorAll<HTMLElement>('[data-key]')).find(
        (el) => el.dataset.key === focusNext.current,
      );
      const element = match?.querySelector<HTMLElement>('[data-primary]');
      if (element) {
        focusNext.current = null;
        element.focus({ preventScroll: true });
      }
    }
  });
  function keyboard(event: KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    const target = event.target as HTMLElement;
    if (event.key === '/' && target !== input.current) {
      event.preventDefault();
      event.stopPropagation();
      input.current?.focus();
      return;
    }
    if (event.key === 'Escape' && search) {
      event.preventDefault();
      event.stopPropagation();
      filter('');
      input.current?.focus();
      return;
    }
    if (target === input.current) {
      if (event.key === 'ArrowDown' || event.key === 'Enter') {
        event.preventDefault();
        focusAt(0);
      }
      return;
    }
    if (!target.hasAttribute('data-primary')) return;
    const index = Number(target.closest<HTMLElement>('[data-i]')?.dataset.i);
    const row = rows[index];
    if (!row) return;
    switch (event.key) {
      case 'Home':
        focusAt(0);
        break;
      case 'End':
        focusAt(rows.length - 1);
        break;
      case 'ArrowDown':
        focusAt(index + 1);
        break;
      case 'ArrowUp':
        if (index) focusAt(index - 1);
        else input.current?.focus();
        break;
      case 'ArrowRight':
        if (active && row.item.thread) show('Threads', row.item.thread.id);
        else if (row.expandable && !row.open) expand(row.item.key);
        else if (rows[index + 1]?.depth > row.depth) focusAt(index + 1);
        break;
      case 'ArrowLeft':
        if (row.open) expand(row.item.key);
        else
          for (let i = index - 1; i >= 0; i--)
            if (rows[i].depth < row.depth) {
              focusAt(i);
              break;
            }
        break;
      case ' ':
        if (target.tagName === 'A') target.click();
        else return;
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
  }
  function foldAll() {
    const next = new Set<string>();
    function visit(entry: Entry) {
      if (entry.children.length) {
        next.add(entry.key);
        entry.children.forEach(visit);
      }
    }
    if (!open.size) model[view].forEach(visit);
    setOpened({ ...opened, [view]: next });
    scroll(0);
  }
  const jump = view === 'Threads' ? 'Folders' : 'Threads';
  const hint = active ? 'Search active threads' : 'Search threads and folders';
  const link = chosen && (view === 'Threads' ? chosen.folder : chosen.title);
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Delegate keys from the focused sidebar controls.
    <div className="thp" role="group" onKeyDown={keyboard}>
      <div className="thp-head" ref={bar}>
        <nav aria-label="Thread House views">
          {tabs.map((name) => (
            <button className="thp-tab" key={name} aria-pressed={name === view} onClick={() => show(name)}>
              {name}
              {name === 'Active' && (
                <span className={model.Active.length ? 'thp-total' : ''} aria-live="polite">
                  {model.Active.length}
                </span>
              )}
            </button>
          ))}
          {!active && !query && (
            <div className="thp-tools">
              {view === 'Folders' && props.project && (
                <button
                  className="thp-tool"
                  aria-label="Manage folders"
                  title="Manage folders"
                  onClick={props.onManage}
                >
                  <Icon name="MoreHorizontal" />
                </button>
              )}
              <button
                className="thp-tool"
                aria-label={open.size ? 'Collapse all' : 'Expand all'}
                title={open.size ? 'Collapse all' : 'Expand all'}
                onClick={foldAll}
              >
                <Mark type={open.size ? 'collapse' : 'expand'} />
              </button>
            </div>
          )}
        </nav>
        <div className="thp-search">
          <Icon name="Search" />
          <input
            ref={input}
            value={search}
            type="text"
            autoComplete="off"
            spellCheck={false}
            aria-label={hint}
            placeholder={viewport.width < 280 ? 'Search' : hint}
            onChange={(event) => filter(event.target.value)}
          />
          {search ? (
            <button
              aria-label="Clear search"
              className="thp-tool"
              onClick={() => {
                filter('');
                input.current?.focus();
              }}
            >
              <Icon name="X" />
            </button>
          ) : active ? (
            <kbd>/</kbd>
          ) : (
            <label className="thp-period" title={'Updated · ' + periods[period]}>
              <Icon name="Clock" />
              {period === 'all' ? 'All' : period + 'd'}
              <select
                aria-label="Updated"
                value={period}
                onChange={(e) => updatePeriod(e.target.value as Period)}
              >
                {Object.entries(periods).map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {(!connected || status === 'error') && (
          <div className="thp-note" role="status">
            {status === 'error' ? 'Could not load threads.' : 'Reconnecting…'}
          </div>
        )}
        {error && (
          <div className="thp-note" role="status" title={error}>
            Some folders could not be loaded. <button onClick={retry}>Retry</button>
          </div>
        )}
      </div>
      {!rows.length ? (
        <div className="thp-empty" role="status">
          {status === 'loading' ? (
            'Loading threads…'
          ) : query ? (
            <>
              <b>No matching {active ? 'active ' : ''}threads</b>
              <button
                onClick={() => {
                  filter('');
                  input.current?.focus();
                }}
              >
                Clear search
              </button>
            </>
          ) : active ? (
            <>
              <b>No active threads</b>
              <span>Nothing is running right now.</span>
              <button onClick={() => show('Threads')}>View threads</button>
            </>
          ) : (
            <>
              <b>No threads in this period</b>
              {period !== 'all' && <button onClick={() => updatePeriod('all')}>Show all</button>}
            </>
          )}
        </div>
      ) : (
        <div
          role="tree"
          ref={list}
          aria-label={query ? 'Search results' : view}
          className="thp-tree"
          style={{ height }}
        >
          {windowRows.map(({ row, index, top, size, separate }) => {
            const item = row.item;
            const rowProps: RowProps = {
              row,
              active,
              tree,
              period,
              current: item.thread?.id === current,
              search: !!query,
              tabIndex: tabKey === item.key ? 0 : -1,
              status: item.thread ? statuses.get(item.thread.id) : undefined,
              toggle: () => expand(item.key),
              clear: () => filter(''),
              onNavigate: props.onNavigate,
              reveal: () => show('Threads', item.thread?.id),
            };
            return (
              <div
                key={item.key}
                data-key={item.key}
                data-i={index}
                className={'thp-slot' + (separate ? ' thp-break' : '')}
                onFocus={() => setFocus(item.key)}
                style={{ height: size, top, '--thp-depth': Math.min(row.depth, 6) } as CSSProperties}
              >
                {tree && row.depth > 0 && <Guides guides={row.guides} />}
                {item.thread ? <ThreadLine {...rowProps} /> : <FolderLine {...rowProps} />}
              </div>
            );
          })}
        </div>
      )}
      {!active && !query && chosen && link && (
        <div className="thp-bottom">
          <button
            title={'Show in ' + jump + ' · ' + link}
            aria-label={'Show in ' + jump}
            onClick={() => show(jump, chosen.thread?.id)}
          >
            {jump === 'Folders' ? <Icon name="Folder" /> : <Mark type="chat" />}
            <span>{link}</span>
            <span className="thp-target">Show in {jump}</span>
            <Mark type="arrow" />
          </button>
        </div>
      )}
    </div>
  );
}

function setScrollTop(host: HTMLElement, top: number) {
  host.scrollTop = Math.max(0, top);
}
