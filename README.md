# Thread House

**Find a conversation, browse a repository, or see who is working in BB.**

Use **Threads** for the conversation tree, **Folders** for repository and virtual folders, and **Active** for ongoing work across Projects. Each view opens threads in the same sidebar.

## Install and enable

Requires BB 0.52.0 or later with Plugin SDK 0.6.255 or later.

```sh
bb plugin install git:https://github.com/Velklish/bb-plugin-thread-house.git@v0.1.6
```

Open **Settings → Installed plugins → Thread House** and optionally choose **Folder editor Project**. Threads, Active, and the read-only Folders view work across all visible Projects even when this setting is empty; the setting selects the Project whose repository assignments and custom folders can be edited.

BB installs plugins on the server. Its sidebar replacement is global: Thread House renders the entire list, with one chronological Threads tree and project-labelled Folders groups. Repository discovery and editing remain scoped to the selected Folder editor Project; other Projects use checkout paths and metadata already present in BB without extra machine scans. Clearing the setting disables folder management but keeps navigation available.

Choose the sidebar provider under **Settings → Appearance → Sidebar** if another thread-list plugin is active.

## Browse threads

- **Threads** keeps agents beneath their parent. **Folders** uses the same rows and indentation, with each thread in one folder. Switch between views to find the open thread in context.
- **Updated** filters both views by each thread's own last update. A folder count includes matching threads in nested folders. Older parents, pins and ongoing work can remain visible for context without adding to the count.
- **Active** lists individual threads with ongoing work across Projects regardless of **Updated**. **Show in Threads** opens the conversation tree at that thread.
- Search by title, folder, path or provider. Search in **Active** stays within ongoing work. Press **Escape** to clear the search. This client remembers the selected view and period for the Project.
- Local clones with a verified Git source share its folder, including clones of other local clones. The original checkout path stays available on the thread. Git discovery runs locally without fetching.

## Manage folders

Choose **Folders → Manage folders** (the three dots) for the full editor, including **Pinned**, **Needs input**, **Recent**, drag and drop and repository assignments. Choose **Back to Folders** to return. The following controls apply in the editor.

- Git repositories and worktrees are detected from each thread's environment, on the machine that owns it.
- Worktrees that share a Git common directory use the same automatic repository folder. The folder label comes from the shared Git directory; assignments resolve to the actual checkout path.
- Children using the same environment inherit their parent's repository assignment.
- A parent with children in other folders appears there as a compact, muted link without metadata or selected highlighting. Its own folder keeps the full row. Each copy can be expanded independently.
- Thread subtitles show the branch reported by that thread's BB environment when it differs from `main` and `master`. Checkout context stays visible where useful. A **Git worktree** icon marks environments BB reports as worktrees.
- Clones with the same Git origin can share a folder while retaining their individual checkout labels. Folder actions can separate them again.
- Create, nest, rename, pin, sort, and reorder virtual folders. Drag threads between folders and reorder siblings, or use **Move to…** in the thread or folder actions menu. If repository labels collide, the destination includes the checkout path, even for nested folders. Folder destinations exclude the folder itself and its descendants; **Top level** moves a folder out of its parent.
- Navigate rows with **Arrow Up/Down**, **Home/End**, and **Arrow Left/Right** to collapse, expand, or reach a parent. Navigation scrolls virtualized rows into view without opening a thread. **Tab** enters at a visible row and reaches its actions. **Enter** opens a focused thread.
- **Undo** restores the last layout change in this window, including moves, folder removal, sorting, and grouping. It preserves the current **Updated** filter and collapse state. A layout received from another window clears Undo so it cannot overwrite that window's work.
- Reordering siblings switches their folder to **Manual** sorting. Threads and folders that appear after a manual order was saved are shown above it, newest first. Choose another **Sort by** mode or **Reset folder order** to return to automatic ordering.
- A thread without its own location follows its nearest moved ancestor, so agents started later stay in their parent's folder. Drag one elsewhere to place it separately; **Automatic folder** returns it to its parent's folder. Moving or restoring a parent preserves children placed in other folders. Older duplicated placements that merely followed the parent are removed when that parent moves.
- Collapsing a folder also collapses its nested folders. Reopening the parent leaves those folders collapsed. Busy threads and threads with unread activity or a host-reported BB status indicator remain visible with their parent paths; quiet branches stay hidden. The folder still reports itself as collapsed and describes why some threads remain visible. Expanding a visible nested folder also opens its path. Collapsing a folder does not expand a session that was already collapsed. Retained rows disappear when work and attention clear, while the folder stays collapsed. **Updated** still applies.
- The currently opened thread and its parent path remain in the tree even when idle, outside **Updated**, or beneath collapsed folders, parent threads, or a Project. Switching threads moves this exception to the newly opened thread without changing saved collapse preferences.
- An opened internal helper thread also appears while selected; other hidden helper threads stay hidden.
- **Pinned** at the top shows visible, unarchived pinned threads from every Project in BB's pin order. **Updated** does not hide these entries. Use the normal BB thread actions to pin or unpin; repository and virtual-folder entries remain in place.
- Filter the selected Project by **Updated**: **Last 24 hours**, **Last 3 days**, **Last 7 days**, or **All**. Other Projects are not affected by this filter. When the selected Project has no matches, **Show all** clears the time filter.
- **Search threads and repositories** searches titles, repository names, and the **Project root** label across the selected Project, including threads outside **Updated**. Title matches can appear while repositories are still loading. Search waits for the default checkout before ruling out a **Project root** match. If a relevant lookup fails, an empty result says the repository search is incomplete. Matching threads retain their repository and parent path. Clear the field or press **Escape** to return to the previous filters and collapsed folders.
- **Sidebar actions** contains **New folder** and **Refresh repositories** beside search and the activity period. Thread actions surface on hover and focus, and stay visible on touch.
- **Project root** identifies a repository whose path and host match the Project's default checkout. Other repository folders keep their names and counts.
- Expanded repository folders start with ten quiet thread families. **Show more** reveals ten more in that folder. Open, pinned, active, and unread threads keep their parent paths visible beyond that limit.
- **Needs input** appears when at least one visible, unarchived thread is waiting. A thread can show unread activity alongside a work indicator, including when work is running in a child.
- **Recent** shows a separate indicator on rows with child threads waiting for input. On a narrow sidebar, indentation compresses and this indicator takes priority over secondary icons. **Recent** is hidden when it has no entries. Empty folders have no disclosure arrow, but you can still focus, drag, and manage them.
- Open **Actions → Repository → Choose path…** when a thread starts in a parent directory and edits a nested repository.

Virtual folder layout is stored separately for each enabled Project in the browser. Windows sharing that storage pick up each other's changes. A saved field that cannot be read falls back to its default without discarding the rest of the layout. Repository assignments are stored in the thread's plugin metadata; neither changes Git files or the index.

```sh
bb thread-house assign --path /projects/sample-app
bb thread-house assign --thread thr_example --path /projects/sample-app --json
bb thread-house clear --thread thr_example --json
```

`clear` removes only this plugin's `repository` assignment. Commands reject threads outside the enabled Project. Git failures are displayed rather than silently treated as empty repositories.

Thread House remembers Git-confirmed repositories for each Project and environment. If a checkout disappears, a saved result is used only for the same host and path. For older missing checkouts without a saved result, the nearest known ancestor can provide a folder. The thread tooltip identifies that ancestor. Inferred folders are never saved as repository assignments. Existing non-Git directories do not trigger inference. Explicit assignments and manual folder placements take priority. Choosing a missing path still reports an error.

Repository discovery limits concurrent SDK and host reads to eight across sidebar requests. Temporary network failures retry up to three attempts per load, with 250 ms and 750 ms delays. Previously loaded repository folders remain visible during failures. After the final attempt, **Retry** starts a fresh load. The toolbar shows refresh progress and disables duplicate manual requests. Events arriving during a load are combined into one subsequent load; reconnecting clients resume automatically. Threads remain navigable while repository discovery loads.

Errors from **Assign repository** stay with that operation: **Edit path…** reopens the failed path, and **Dismiss** clears the notice. Permanent errors remain visible without automatic retries. A thread that no longer exists is skipped, so the other threads still load. Backend logs identify the failed operation and the underlying network error when available. Environment Git probe timeouts are retried. A local Git failure while checking a saved assignment preserves that assignment and does not fail other environments; SDK and host transport failures still surface for retry.

Each load reads an environment once, even when several assignments refer to it. Concurrent automatic probes share work, successful results are cached for five minutes, and non-Git or failed probes are not cached. **Assign** always probes freshly. **Refresh** invalidates in-flight cache entries as well as completed ones, so an older probe cannot repopulate the new cache.

## Develop

Use BB 0.52.0 and Node.js 26. Configure local private rules before committing or pushing.

```sh
npm ci --ignore-scripts
npx --no-install promptogate install-hooks
npm test
npm run typecheck
npm run build
npx --no-install promptogate lint
npx --no-install promptogate check --history --require-private-rules
bb plugin install path:/absolute/path/to/bb-plugin-thread-house
```

Release commits include the generated `dist/` artifacts. BB also builds from source during Git installation with production dependencies. Build with the supported BB/SDK versions before tagging a release.

### Architecture

- `sidebar.ts` organizes the three views and calculates counts. `sidebar-view.tsx` renders visible rows, and `use-locations.ts` loads repository data in batches.
- `model.ts` shares repository resolution and ancestor inference between the sidebar and the editor.
- `repository-discovery.ts` owns probe sharing, cache lifetime, invalidation, and repository identity; `server.ts` connects it to BB host RPC and project-scoped assignments.
- `use-repository-data.ts` owns one active client load, queued refreshes, retries, reconnection, and retention of the last readable repository state.
- `use-layout-preferences.ts` owns persistence, cross-window adoption, and one-step layout Undo. `preferences.ts` and `folders.ts` define placement, inheritance, ordering, and valid folder moves.
- `app.tsx` switches between the sidebar and the editor and composes these modules with BB thread actions, the virtual tree, keyboard focus, and dialogs. Tests exercise the RPC and rendered sidebar contracts, including delayed responses and storage events.
