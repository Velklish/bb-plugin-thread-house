---
name: thread-house
description: Assign a BB thread to the Git repository it works on, so Thread House can organize the enabled Project's sidebar.
---

Use `bb thread-house assign --path /absolute/repository/path` when a thread starts in a parent directory and works in a nested repository. The command defaults to the current thread; use `--thread <id>` to select one explicitly.

Choose the repository this thread edits. Linked worktrees share their repository's automatic folder. Repository assignments are thread metadata and do not change files or Git state.

Use `bb thread-house clear` to remove the assignment and restore automatic discovery from the environment or parent thread.

**Threads** shows the conversation tree. **Folders** counts threads by their own last update within **Updated**. **Active** shows ongoing work across Projects. Local Git clones share their verified source folder. When a checkout disappears, its last confirmed repository can be reused for the same environment, host and path. A folder inferred from an ancestor is a display hint and does not change repository metadata.

## Manage folders

Choose **Folders → Manage folders** to edit the layout and repository assignments. Choose **Back to Folders** to return. The following controls apply in the editor.

Collapsing a folder also collapses its nested folders. Reopening the parent leaves those folders collapsed. Busy threads and threads with unread activity or a host-reported BB status indicator remain visible with their parent paths. Quiet branches stay hidden. The disclosure arrow points right on a collapsed folder even when retained rows are visible. Expanding a visible nested folder also expands its path. A collapsed parent thread keeps its children hidden unless a child is currently opened. When work and attention clear, retained rows disappear without reopening the folder. The **Updated** filter still applies.

The currently opened thread and its parent path remain in the tree even when idle, outside **Updated**, or beneath collapsed folders, parent threads, or a Project. Navigating to another thread moves this exception without changing saved collapse preferences.

Parents projected into their children's other folders appear as compact, muted links without subtitles or selected highlighting. Their own folder keeps the full row, including when a parent is retained by **Updated** for a recent child. Each copy expands independently and navigates to the parent. Thread subtitles omit machine names. The fork icon with the **Git worktree** tooltip appears only when BB explicitly reports `environment.isWorktree === true`.

An opened internal helper thread also appears while selected; other hidden helper threads stay hidden.

The sidebar's **Pinned** section shows visible, unarchived pinned threads from every Project in BB's pin order, independently of **Updated**. Pin and unpin through the normal BB thread actions. Pinned entries also retain their repository or virtual-folder location.

Repository loading automatically retries temporary network failures up to three attempts and retains previously loaded folders. Use **Retry** after the final failure; backend logs include the failed SDK or host operation and its network cause when available.

Reordering sibling threads switches their folder to **Manual** sorting; threads and folders that appear after a manual order was saved are shown above it, newest first. A thread without its own location follows the nearest ancestor that was moved to a folder, so agents started later stay with their parent.


Use **Move to…** in thread or folder actions to organize without dragging. If repository labels collide, the destination includes the checkout path, even for nested folders. Children follow a moved parent unless they have a separate placement; **Automatic folder** preserves those independently placed children. **Undo** restores the last layout change in this window, without changing Updated or collapse preferences. Receiving a layout from another window clears Undo.

Use Tab to enter the tree at a visible row or reach its actions, Arrow Up/Down and Home/End to navigate, Arrow Left/Right to collapse, expand, or reach a parent, and Enter to open a thread. A folder still reports itself as collapsed when it shows only retained threads. Its disclosure control explains why those rows are visible. Empty folders have no disclosure control but keep their actions. **Recent** marks parent rows with descendants waiting for input and is hidden when it has no entries. **Show all** clears an Updated filter with no matches in the enabled Project.

Search accepts **Project root** as well as that checkout's repository name. Title matches can appear before repository lookup finishes. Search waits for the default checkout before ruling out a **Project root** match. If a relevant lookup fails, an empty result says the repository search is incomplete.

**Assign** always checks the path freshly, including after git init. Repository refreshes are coalesced during a load; the toolbar reports progress. Assignment errors offer **Edit path…** or **Dismiss**, while discovery errors offer **Retry**. A Git probe timeout is retried as a transient failure.
