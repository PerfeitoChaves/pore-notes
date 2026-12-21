# Desktop window layouts of leading note-taking / PKM apps (state as of late 2026)

Scope: desktop and web windows of 1024 px and wider. Apps covered in depth (official docs or changelogs): Notion, Obsidian, Capacities, Anytype, Heptabase, Tana (both the new Tana and Tana Outliner), Craft, Bear, Apple Notes, Logseq. Covered lightly: UpNote, Reflect.
Research date: 2026-12-14. The date of each source is given where known. Treat anything dated 2023 or earlier as possibly outdated.

---

## 1. Primary navigation: single sidebar, icon rail + sidebar, or no persistent sidebar? Top-level items, number of destinations, collapsing

### Takeaway
Almost every app uses one resizable, collapsible left sidebar. Its top block is a handful of global destinations (search, home/today, calendar, AI, inbox). Below that sit user-defined containers (pins/favorites, spaces/teamspaces, object types, folders/tags). Only two apps add a separate rail. Obsidian has a slim icon ribbon, which is hidden by default in new vaults. Anytype has a far-left "Vault" column of spaces beside a per-space sidebar. Heptabase also stands out: its open tabs live vertically in the lower half of the left sidebar.

### Cited Findings

**Notion (sidebar redesigned into tabs, 2026)**
- The sidebar is "made of top-level tabs". Each tab holds shortcuts (buttons that create or open things) and sections. Tabs can be preset by Notion or by the workspace, and users can show, hide, reorder, add or remove them. — [Notion Help: Navigate with the sidebar](https://www.notion.com/help/navigate-with-the-sidebar)
- Tabs named in the help center: **Home**, **"Chats with Notion AI"** (custom Agents plus chat history sorted by recency) and **Meetings** (upcoming events and meeting history). Search and Inbox are described as sidebar features, not tabs. — [Notion Help: Sidebar](https://www.notion.com/help/sidebar)
- Home tab sections: Upcoming events, Recents, Favorites, Agents, Teamspaces, Shared pages, Private pages, Notion apps. "My Tasks", Library, Marketplace, Help and Trash stay pinned at the bottom. — [Notion Help: Navigate with the sidebar](https://www.notion.com/help/navigate-with-the-sidebar)
- Some sections only appear when they apply: Favorites after the first favorite, Teamspaces on Plus/Business/Enterprise plans, Shared once you invite someone to a page. Private is always present. — [Notion Help: Navigate with the sidebar](https://www.notion.com/help/navigate-with-the-sidebar)
- The Inbox sits in the top-right corner of the sidebar and "can't be hidden or moved". The "New item menu" sits next to it and creates a page, an AI chat or a meeting note. — [Notion Help: Sidebar](https://www.notion.com/help/sidebar)
- Collapsing and resizing:
  - The sidebar collapses or expands with "<<" / ">>" or cmd/ctrl + \ and resizes by dragging its right edge.
  - Individual sections (Favorites, Shared, Private, Teamspaces) collapse by clicking their headings.
  - A "More" link opens a Private or Shared pane listing all pages, which can be kept open with ">>".
  — [Notion Help: Navigate with the sidebar](https://www.notion.com/help/navigate-with-the-sidebar)
- Workspaces with AI turned off on Business/Enterprise plans see a "New" button in place of the AI chat tab. — [Notion Help: Navigate with the sidebar](https://www.notion.com/help/navigate-with-the-sidebar)
- Inconsistency in the official page: it places the workspace switcher both "at the bottom" of the sidebar and "at the very top" (FAQ). — [Notion Help: Navigate with the sidebar](https://www.notion.com/help/navigate-with-the-sidebar)
- Third-party accounts of the tab structure differ:
  - Matthias Frank (March 2026; German version updated June 2026) describes a "tabbed bar at the top for Home, Search, and Inbox" and says the new sidebar was opt-in, enabled by clicking the workspace name. — [matthiasfrank.de](https://matthiasfrank.de/en/notion-updates/ui-update-the-new-opt-in-sidebar.md)
  - AlternativeTo (March 2026) says Notion 3.4 split the sidebar into four customizable tabs: pages, agent chats, meetings and notifications. — [AlternativeTo](https://alternativeto.net/news/2026/3/notion-3-4-adds-dashboard-sidebar-revamp-tabs-block-page-archiving-and-presentation-mode/)

**Obsidian (icon ribbon + left and right sidebars)**
- The ribbon is "a space for common commands". On desktop it sits in the left sidebar and "remains visible even when the left Sidebar is closed".
  - New vaults hide it by default. When it is hidden, most of its actions can be run from the Command palette.
  - Show or hide it via View → Ribbon, the right-click menu of the left sidebar toggle, or Settings → Interface. Icons can be reordered by dragging and unchecked via right-click.
  - The layout persists in `workspace.json`.
  — [Obsidian Help: Ribbon](https://obsidian.md/help/ribbon)
- The vault switcher, help and Settings live in the "Vault profile" at the bottom of the left sidebar. — [Obsidian Help: Ribbon](https://obsidian.md/help/ribbon)
- "Sidebars hold tabs created by plugins", for example Backlinks, Outgoing links and the File explorer.
  - Only one tab per pane is visible at a time.
  - The sidebar can hold several tab groups, made by dragging a tab icon above or below an existing group.
  - Collapsed sidebars are opened with left/right expand icons or the "Toggle left/right" commands.
  — [Obsidian Help: Sidebar](https://obsidian.md/help/sidebar)
- There are two sidebars (left and right), which can be collapsed. On desktop, notes can also be dragged into a sidebar to keep them visible next to the editor. — [Obsidian Help: Workspace](https://obsidian.md/help/workspace) (via search summary)

**Anytype (two-column navigation: Vault + per-space sidebar)**
- The **Vault Sidebar** at the far left lists all your spaces (the docs now call them "Channels"). It also holds "Vault Settings", "Keyboard Shortcuts" and Resources (contact, release notes, version). A `?` button sits at the bottom-left. — [Anytype Docs: Sidebar](https://doc.anytype.io/anytype/basics/sidebar)
- The **Channel Sidebar** (the second column, one per space) has:
  - a header with the channel name/icon, "Create" (new Object, with a dropdown), "Search" (scoped to the channel), "Members" and "Channel Menu";
  - sections in this default order: **Pins** (set by the owner and shared with everyone), **Favorites** (personal), **Unread**, **Recently Edited**, **Types**, **Bin**. Sections can be hidden or reordered.
  — [Anytype Docs: Sidebar](https://doc.anytype.io/anytype/basics/sidebar)
- Widgets are "interactive feeds that display information right in your Sidebar", set per person or for the whole channel. — [Anytype Docs: Widgets](https://doc.anytype.io/anytype/basics/sidebar/widgets) (via search summary)
- Collapsing and resizing:
  - Drag the edge to resize; drag it left until it disappears to collapse.
  - Auto show/hide is a setting in Vault Settings.
  - Narrowing the Vault past a threshold switches it to a compact mode automatically.
  - The Channel sidebar resizes on its own.
  — [Anytype Docs: Sidebar](https://doc.anytype.io/anytype/basics/sidebar)

**Capacities (single sidebar)**
- Top to bottom:
  - space switcher at the top left (called "Notes" for new users);
  - "+ New" (create an object of any type), a Search icon, and a star icon for the "AI assistant" (if enabled);
  - "Calendar", with "Tasks" shown above it once you save your first task;
  - "Shared";
  - the list of **Object types** (reorderable, order synced across devices);
  - user **Sections** of pins ("New Section");
  - collapsible Help Sections at the bottom (chatbot, academy, docs, Feedback, What's new, trash);
  - bottom account buttons: Settings cog, Focus Mode, sun/moon appearance toggle, account.
  — [Capacities Docs: User interface](https://docs.capacities.io/reference/user-interface)

**Heptabase (sidebar split into "apps" on top and vertical tabs below)**
- Upper half: a "Research a topic" button, then the apps **Inbox**, **Journal**, **Whiteboard**, **Card Library**, **Tag Database**, **Highlight** (only shown if highlights exist) and **Chat**. — [Heptabase Wiki: User interface logic](https://wiki.heptabase.com/user-interface-logic)
- Lower half: the **tab system**.
  - "New tab" opens a Google-like start screen.
  - Tab types: normal tabs, web tabs (desktop only), pinned tabs (stay at the top of the sidebar), tab folders, and tab groups for separate contexts such as "Work"/"Life".
  — [Heptabase Wiki: User interface logic](https://wiki.heptabase.com/user-interface-logic)

**Tana: two products in 2026**
- The new **Tana** (tana.inc) describes itself as "an agentic meeting platform". It is separate from **Tana Outliner** (outliner.tana.inc), the Supertags/nodes note-taking outliner. — [Tana: Interface](https://tana.inc/learn/features/interface)
- New Tana sidebar, top to bottom:
  - a flat list: **Search**, **Home** (day-by-day timeline of meetings), **Calendar** (day/week/month), **Work** (Waiting on you, Tasks, Chats) and **Spaces** (expandable to show each space's types);
  - **Pins**, which can be grouped into sections;
  - an account menu at the bottom with a `?` menu (Download apps, Learn, Changelog, Status).
  — [Tana: Interface](https://tana.inc/learn/features/interface)
- New Tana sidebar behavior: on wide screens it is always visible and resizable. On narrow screens it opens as an overlay. `toggle-sidebar` shows or hides it. — [Tana: Interface](https://tana.inc/learn/features/interface)
- Tana Outliner sidebar:
  - The top section holds "your Daily Page, Supertags, AI chats and the Inbox (optional)". Right-click to show, hide or reorder.
  - Pins can be nodes, projects, meeting hubs or live searches. Items with progress bars show circular percentage indicators.
  - The toggle cycles **Full → Minimized → Hidden**, with commands "Show sidebar", "Show mini sidebar" and "Toggle sidebar".
  — [Tana Outliner blog: A more flexible sidebar](https://outliner.tana.inc/blog/a-more-flexible-sidebar-with-resizing-and-customization) (post undated)

**Craft (single sidebar organized by Spaces)**
- Version 3.3.7 brought a "Sidebar redesign with improved spacing, colors, and hierarchy", a simpler space selector, and hierarchy lines for folder navigation. — [Craft blog: update 3.3.7](https://www.craft.do/blog/craft-update-3-3-7) (via search summary)
- From 3.4.2 (dated May 4, 2026), users can hide "Imagine" and "Shared with Me" from the sidebar via "Customize Sidebar". — [Craft blog: update 3.4.2](https://www.craft.do/blog/craft-update-3-4-2)
- Marketing mockups show each Space with **Starred**, **Folders** and **Tags**. — [Craft v3 page](https://craft.do/v3)
- Tasks has a sidebar view (Inbox, pinned documents, all notes with tasks), and there is a Calendar view. — [Craft blog: Introducing Tasks](https://www-staff.craft.do/blog/introducing-tasks) (via search summary)

**Bear (three panes: sidebar → note list → editor)**
- Three views are available: editor only; notes list and editor; and tags sidebar, notes list and editor. — [Podfeet: Bear 2](https://www.podfeet.com/blog/2023/07/bear-2/) (via search summary)
- Bear 2 lets you "Pin tags" to the top of the sidebar. — [Bear FAQ: What's new in Bear 2](https://bear.app/faq/whats-new-in-bear-2/)
- The sidebar and note list are hidden via the View menu or trackpad swipes. — [Bear FAQ: Hide the sidebar and note list](https://bear.app/faq/hide-the-sidebar-and-note-list-on-mac-and-ipad/)

**Apple Notes (three columns: folders → notes list/gallery → note)**
- The sidebar lists folders under each account (View → Show Folders; View → Show Note Count). Notes in the selected folder appear to the right. Notes can be shown as a list or a gallery grid. — [Apple Support: View your notes in Notes on Mac](https://support.apple.com/guide/notes/apd8b73d28be/mac)

**Logseq (left sidebar + right sidebar)**
- Logseq 0.9.14 (18 Aug 2023) restyled the left sidebar so that it "now better blends in with the rest of Logseq". Items show their keyboard shortcuts on hover. — [Logseq blog 0.9.14](https://blog.logseq.com/logseq-0-9-14-better-sidebars-and-smart-merge-for-sync/)
- The left sidebar's menu items can only be hidden with custom CSS; there is no toggle. — [Unofficial Logseq docs](https://unofficial-logseq-docs.gitbook.io/unofficial-logseq-docs/beginner-to-advance-features/customise-left-sidebar-menu) (unofficial, file-based version, possibly outdated)

**UpNote (three panes: sidebar → note list → editor)**
- The sidebar has three parts:
  - an **All Notes** section with default filters To-Do, Uncategorized and Unsynced (more can be added);
  - a **Notebooks** section with nested sub-notebooks that can be expanded or collapsed;
  - a **Tags** section (tags can be hidden from it).
  — [UpNote Help: Filter your notes](https://help.getupnote.com/get-organized/filter-your-notes); [UpNote Help: Hide and show tags](https://help.getupnote.com/organize-and-manage-notes/organize-with-tags/hide-and-show-tags-in-the-sidebar); [UpNote Help: Sub notebooks](https://help.getupnote.com/organize-and-manage-notes/organize-with-notebooks/sub-notebooks) (via search summary)

### Inferences
- **The dominant pattern is one left sidebar with three layers:**
  1. global destinations and actions at the top (Search, New, Home/Today, Calendar, AI, Inbox);
  2. user curation in the middle (Favorites/Pins/Starred/Sections);
  3. structure at the bottom of the scroll (Teamspaces/Spaces/Types/Folders/Tags), with Settings, Trash and Help pinned to the very bottom.

  Notion, Capacities, Anytype's channel sidebar, Tana (both products) and Craft all follow this.
- **Number of fixed top-level destinations** (my count from the docs above):
  - Notion: 3–4 tabs, plus Search/Inbox/New.
  - New Tana: 5 rows (Search, Home, Calendar, Work, Spaces).
  - Heptabase: 7 apps.
  - Capacities: about 4–5 (New, Search, AI, Calendar, Tasks), plus Shared.
  - Anytype: 6 default sections.

  The usual range is about 4–7 fixed items before user content starts.
- **Ribbons/rails are now the minority.** Obsidian keeps its ribbon but hides it by default in new vaults and moved Settings and vault switching into a "Vault profile" at the bottom of the sidebar. That points to convergence on the single-sidebar model. Anytype's Vault column is the main remaining "rail + sidebar" design, and it works as a space switcher, not as a set of feature icons (like Slack/Discord).
- **Notion has made the sidebar itself tabbed** (Home / AI chats / Meetings), so the sidebar becomes multi-mode. Heptabase does something similar by putting document tabs inside the sidebar.
- **The three-pane "sidebar → list → editor" layout** (like an email client) survives in the Apple-ecosystem and simpler apps: Apple Notes, Bear, UpNote. Graph/object/outliner PKM apps use "sidebar → document" without a middle list.
- **Collapse behavior is converging** on: drag-to-resize, a toggle button plus shortcut (Notion cmd/ctrl+\, Tana `toggle-sidebar`), collapsible section headers, and sometimes an intermediate "mini/compact" state (Tana Outliner Full → Minimized → Hidden; Anytype auto-compact Vault).

### Gaps
- Notion's exact tab set is unresolved. Official help names Home / Chats with Notion AI / Meetings, with Search/Inbox as features. Third parties report "Home, Search, Inbox" tabs (Matthias Frank) or four tabs including notifications (AlternativeTo). I also could not confirm whether the 2026 sidebar is still opt-in or the default by late 2026.
- Obsidian's default sidebar tabs (I believe Files/Search/Bookmarks on the left; Backlinks/Outgoing links/Tags/Outline/Properties on the right) are not listed on the fetched help pages. The version that moved Settings into the "Vault profile" and hid the ribbon by default was not found.
- Bear's sidebar sections (Notes, Untagged, Todo, Today, Locked, Archive, Trash) are not described on the Bear 2 FAQ page I fetched, so they are unverified here.
- I found no description of the left sidebar items in Logseq's DB version (2025–2026). Older file-based Logseq had Journals, Flashcards, Graph view and All pages, but this is not verified from a fetched source.
- Reflect's sidebar contents could not be found in any source. Only a changelog fix mentions that the sidebar can be resized.
- Anytype now uses "Channel" where it used to say "Space". The release that introduced this wording was not identified.

---

## 2. Content area: tabs, split panes, stacked/sliding panes, right-hand sidebars (backlinks, outline, properties, AI), inspectors, breadcrumbs, top bars

### Takeaway
Tabs are now standard in the desktop PKM apps: Obsidian since 1.0 (Oct 2022), plus Capacities, Heptabase and Tana. Split or side-by-side panes are common in the PKM tools (Obsidian tab groups, Tana panels/split, Heptabase side panel, Capacities side panel). A right-hand panel for context (outline/TOC, backlinks, info, AI chat) is near-universal, and it increasingly appears as a toggleable or hover inspector instead of a permanent column. The Apple-style apps (Apple Notes, Bear) avoid tabs and use extra windows plus a compact info panel instead.

### Cited Findings
- **Obsidian:**
  - 1.0 (13 Oct 2022) "embraced tabs throughout the UI". Each tab keeps its own navigation history. "Tab stacks" are an alternative view (sliding-pane style), and tab groups and stacks can be mixed.
  - Cmd/Ctrl+Click and Cmd/Ctrl+Enter now open links in a new tab.
  - The window became frameless by default.
  — [Obsidian changelog 1.0.0](https://obsidian.md/changelog/2022-10-13-desktop-v1.0.0)
- **Obsidian:** sidebar panes hold plugin tabs (Backlinks, Outgoing links...). A pinned note or base stays in place, while a pinned pane "stays focused on the last selected note". The Workspaces core plugin saves and restores whole layouts ("Manage workspaces"). The window also has a status bar. — [Obsidian Help: Sidebar](https://obsidian.md/help/sidebar); [Obsidian Help: Workspace](https://obsidian.md/help/workspace) (via search summary)
- **Heptabase:** buttons in the top-right corner of each tab open tools in a right side panel. What is available depends on the tab type:
  - Chat, Card library (with an AI-suggestions filter) and Journal: all tabs;
  - Highlight: PDF and whiteboard tabs;
  - Table of contents and Info: card and whiteboard tabs;
  - Whiteboard location and Insight: card tabs;
  - Task: Journal only.
  — [Heptabase Wiki: User interface logic](https://wiki.heptabase.com/user-interface-logic)
- **Heptabase:** a September 2025 update lets Chat, Card Library and Journal be opened from anywhere. — [Heptabase newsletter 2025-09-12](https://wiki.heptabase.com/newsletters/2025-09-12) (via search summary)
- **Capacities, floating inspector:** a floating inspector on the right edge of object pages opens when you hover its indicator. A pin button in the top bar keeps it open. It has an **Outline** tab (automatic TOC) and an **Info** tab (text stats, created-at). The object menu ("...") sits above the title on the right. — [Capacities Docs: User interface](https://docs.capacities.io/reference/user-interface)
- **Capacities, right sidebar redesign (Release 23, 27 Apr 2023):**
  - The right sidebar is now "only used for additional information" (TOC, linked objects, text stats) and "moved visually into the main content window".
  - Actions moved into the object menu, and page-layout buttons were unified above the title.
  - Tabs can be closed with Cmd/Ctrl+W, and all sidebars and side panels became resizable.
  — [Capacities Release 23](https://capacities.io/whats-new/release-23)
- **Capacities, calendar sidebar:** on large screens a calendar sidebar on the right shows a mini month calendar and the objects dated that day. It is toggled with the calendar icon next to Today. — [Capacities Docs: Dates and daily notes](https://docs.capacities.io/reference/dates-and-daily-notes) (via search summary)
- **New Tana:**
  - Desktop has tabs (multiple documents per window), split view (`open-in-split`) and new windows (`open-in-new-window`).
  - Back/Forward buttons are always visible, and panel toolbars have a back arrow.
  - A title chip appears in the panel toolbar after scrolling.
  — [Tana: Interface](https://tana.inc/learn/features/interface)
- **Tana:** panels open nodes side by side (new panels to the right, resizable divider). Desktop added tabs, and panels keep working inside a tab. Layouts can be saved via Cmd/Ctrl+K → "save layout" (not for docks). — [Tana blog: Tabs and panels in Tana Desktop](https://outliner.tana.inc/blog/tabs-and-panels-in-tana-desktop); [Tana Labs](https://tana.inc/docs/tana-labs) (via search summary)
- **Notion:** "Home moved from a full-page view into a sidebar part". Users whose start page was Home now land on "Last Visited" by default. — [Notion Help: Navigate with the sidebar](https://www.notion.com/help/navigate-with-the-sidebar); [Notion Help: Sidebar](https://www.notion.com/help/sidebar) (Last Visited detail via search summary)
- **Notion 3.4 (March 2026):** added a "tabs block" inside pages, page archiving and presentation mode. — [AlternativeTo](https://alternativeto.net/news/2026/3/notion-3-4-adds-dashboard-sidebar-revamp-tabs-block-page-archiving-and-presentation-mode/)
- **Craft (3.4.2, May 2026):** on Mac, the Craft Assistant (AI) panel can be pinned to the right side of the window by dragging it there or using "Pin to Side". — [Craft blog: update 3.4.2](https://www.craft.do/blog/craft-update-3-4-2)
- **Bear 2:**
  - "All-new Info Panel", more compact, with tabs for "Table of Contents" (live outline from headings 1–6) and "Backlinks".
  - Live in-note stats can be pinned.
  - Note List controls: sort, preview size (small/medium/large), hide attachments.
  — [Bear FAQ: What's new in Bear 2](https://bear.app/faq/whats-new-in-bear-2/)
- **Bear tabs:** Bear users have asked for browser-style tabs on the community forum. — [Bear community: Tabs like Web Browsers](https://community.bear.app/t/tabs-like-web-browsers/9849) (thread title only; status not verified)
- **Apple Notes:** double-clicking a note in the list opens it in its own window. In gallery view a double-click opens the note. The toolbar can be customized (Control-click → Customize Toolbar). — [Apple Support: View your notes in Notes on Mac](https://support.apple.com/guide/notes/apd8b73d28be/mac)
- **Logseq, right sidebar:** 0.9.14 (Aug 2023) lets you collapse, expand and reorder the items in the right sidebar (opened pages and blocks). — [Logseq blog 0.9.14](https://blog.logseq.com/logseq-0-9-14-better-sidebars-and-smart-merge-for-sync/)
- **Logseq, Contents page:** the Contents page is always visible in the right sidebar. — [Unofficial Logseq docs via search](https://unofficial-logseq-docs.gitbook.io/unofficial-logseq-docs/beginner-to-advance-features/customise-left-sidebar-menu) (unofficial)
- **Logseq, DB version:** the changelog says page properties now appear in the right sidebar by default and that the right sidebar has a virtualized table. — [Logseq DB changelog](https://discuss.logseq.com/t/logseq-db-changelog/30013) (via search summary)
- **Reflect:** a backlinks panel lists every daily entry and project page that mentioned the note. — [DEV Community review of Reflect (2026)](https://dev.to/pickuma/reflect-review-is-the-networked-notes-app-worth-it-for-developers-in-2026-1p1m) (via search summary)

### Inferences
- **Shared pattern:** the main content column is surrounded by a contextual right-hand area, organized as tabs. Typical contents: outline/TOC, backlinks/linked objects, info/properties, and more and more often AI chat. Examples: Bear's Info Panel tabs, Capacities' Outline/Info inspector, Heptabase's per-tab-type tools, Obsidian's right sidebar plugin tabs, Craft's pinnable Assistant.
- **Shift to hiding chrome:** Capacities and Logseq moved toward hover-revealed or collapsible panels (Capacities' hover inspector; Logseq showing shortcuts on hover). That suggests a trend of hiding secondary panels until needed.
- **Three models for "many documents at once":**
  1. horizontal tabs plus split groups (Obsidian, Tana desktop, Capacities);
  2. vertical tabs in the sidebar, like the Arc browser (Heptabase);
  3. extra windows plus no tabs (Apple Notes, Bear).

  Sliding/stacked panes (like Andy Matuschak's notes) appear in Obsidian only as an optional "tab stack" view.
- **AI is moving into a right-side panel:** Heptabase Chat, Craft Assistant pinned to the side, and Notion's AI chats tab plus New-item menu.

### Gaps
- Notion's page top bar (breadcrumbs, Share, comments, updates, "..." menu) and its right-side comment/AI panels are not described in the sidebar help pages. I could not verify the 2026 state from a primary source.
- I could not confirm whether Capacities' tab bar is horizontal at the top or how its split view works. Release 23 only confirms that tabs exist (Cmd/Ctrl+W) and that side panels exist.
- Craft's support for tabs, split view and a command palette was not covered by the fetched sources.
- Logseq DB version: whether it added tabs (file-based Logseq had none natively) was not verified.

---

## 3. Where do search, new note / quick capture, settings, trash/archive, daily note/"today" and calendar live?

### Takeaway
Search and "New" almost always sit at the very top of the sidebar, often with ⌘K or ⌘O. Settings, Trash and Help sit at the bottom of the sidebar or in an account/profile menu. Daily note/Today and Calendar have become first-class sidebar destinations in nearly every PKM app (Capacities Calendar, Tana Daily Page/Home/Calendar, Heptabase Journal, Craft Daily Notes/Calendar, Notion Upcoming events/Meetings, Reflect opening on today). Quick capture usually goes to an Inbox: Heptabase Inbox, Tana optional Inbox, Craft Tasks Inbox, Notion Inbox (which is notifications, not capture).

### Cited Findings

| App | Search | New / capture | Settings | Trash / archive | Today / daily | Calendar |
|---|---|---|---|---|---|---|
| Notion | Sidebar feature; cmd/ctrl+K opens the search modal | "New item menu" top-right of sidebar (page / AI chat / meeting note) | Bottom of sidebar | Pinned at bottom of Home tab (30-day retention) | "Upcoming events" section on Home; Meetings tab | "Open in calendar" links out to Notion Calendar; no Calendar tab named |
| Obsidian | Sidebar tab / Command palette | Ribbon / commands | "Vault profile" at bottom of left sidebar | n/a in fetched docs | n/a in fetched docs | n/a |
| Capacities | Search icon at top of sidebar | "+ New" at top | Cog in bottom account buttons | Trash link in bottom Help Sections | Calendar → Today (double-click); Shift+Click opens daily note in side panel | "Calendar" in sidebar (Month/Week/Three days/Day); right calendar sidebar |
| Anytype | "Search" in channel header (channel-scoped) | "Create" in channel header | "Vault Settings" in Vault sidebar; "Channel Menu" | "Bin" section | n/a | n/a |
| Heptabase | Global Search Cmd+O | Cards via Cmd+N go to **Inbox**; "Research a topic" button | n/a | n/a | **Journal** app (+ Task tool) | n/a |
| New Tana | Search (first sidebar row) | Pencil icon → create menu | Account menu / `open-settings` | "Recently archived" inside Settings | Home = meetings timeline opening on now | Calendar row |
| Tana Outliner | n/a | n/a | n/a | n/a | "Daily Page" in top section | n/a |
| Craft | n/a | Quick Entry (3.5.4) | n/a | n/a | Daily Notes | Calendar view (events, reminders, daily notes) |
| UpNote | n/a | n/a | Settings → General | n/a | n/a | n/a |
| Reflect | Advanced search with filters | n/a | n/a | n/a | Opens on today's daily note | n/a |

Sources for the table, by app:
- Notion: [Navigate with the sidebar](https://www.notion.com/help/navigate-with-the-sidebar); [Sidebar](https://www.notion.com/help/sidebar).
- Obsidian: [Ribbon](https://obsidian.md/help/ribbon).
- Capacities: [User interface](https://docs.capacities.io/reference/user-interface); [Dates and daily notes](https://docs.capacities.io/reference/dates-and-daily-notes).
- Anytype: [Sidebar](https://doc.anytype.io/anytype/basics/sidebar).
- Heptabase: [User interface logic](https://wiki.heptabase.com/user-interface-logic).
- New Tana: [Interface](https://tana.inc/learn/features/interface).
- Tana Outliner: [Flexible sidebar](https://outliner.tana.inc/blog/a-more-flexible-sidebar-with-resizing-and-customization).
- Craft: [3.5.4](https://www.craft.do/blog/craft-update-3-5-4); [Introducing Tasks](https://www-staff.craft.do/blog/introducing-tasks) (via search summary).
- UpNote: [Sort notes](https://help.getupnote.com/new-to-upnote/sort-notes) (via search summary).
- Reflect: [DEV review 2026](https://dev.to/pickuma/reflect-review-is-the-networked-notes-app-worth-it-for-developers-in-2026-1p1m); [Reflect changelog](https://reflect.app/changelog) (via search summary).

Additional detail:
- **Notion:**
  - Version 2.40 (11 Jun 2024) made Home calendar-linked, showing Notion Calendar events.
  - By 2026, "Upcoming events" is a section in the Home tab of the sidebar.
  - Trash keeps pages 30 days by default, and Enterprise owners can change that.
  — [Notion Releases 2.40](https://www.notion.com/releases/2024-06-11); [Notion Help: Navigate with the sidebar](https://www.notion.com/help/navigate-with-the-sidebar)
- **Heptabase Inbox** collects cards created with Cmd+N, the mobile app or the web clipper, plus unfinished to-dos and mentions. "Research a topic" turns uploaded PDFs, YouTube links, docs or images into cards on a new whiteboard. — [Heptabase Wiki: User interface logic](https://wiki.heptabase.com/user-interface-logic)
- **Heptabase Journal** has a Task tool showing incomplete to-dos due that day. Its purpose is quick capture without "polluting the Card Library". — [Heptabase Wiki](https://wiki.heptabase.com/user-interface-logic) (via search summary)
- **Craft:**
  - 3.5.0 made tasks a single list in Daily Notes, and completed tasks show on the day they were finished in both Calendar and the Daily Note.
  - 3.6.0 added Daily Notes export and reminder-time badges for tasks in the daily note (macOS).
  — [Craft blog: update 3.5.0](https://www.craft.do/blog/craft-update-3-5-0); [Craft blog: update 3.6.0](https://www.craft.do/blog/craft-update-3-6-0) (via search summary; release dates flagged as inconsistent)
- **New Tana:** "Tasks and People have no sidebar rows"; you reach them via Search and the People view. — [Tana: Interface](https://tana.inc/learn/features/interface)

### Inferences
- **Top of sidebar = create + find; bottom = settings, trash, help, account.** Notion, Capacities, Anytype and Obsidian ("Vault profile") all follow this, and so does new Tana (account menu at the bottom).
- **Trash is being demoted** from a main item to a footer link (Notion bottom pin, Capacities Help Sections) or a last section (Anytype "Bin"). New Tana puts archive inside Settings.
- **Time-based navigation (Today/Calendar/Journal) is now a primary destination** in PKM apps, often combined with meetings (Notion Meetings, new Tana Home timeline). Notion and Tana have both pivoted toward meeting-centric home screens.
- **"Inbox" has two meanings:** in Notion it is notifications; in Heptabase, Craft Tasks and Tana Outliner it is a capture bucket. That is a naming collision a designer should avoid.

### Gaps
- Bear, Apple Notes, Logseq and UpNote: the exact placement of search, new note, settings and trash was not verified from fetched primary sources. From general knowledge, Apple Notes and Bear put search and new note in the toolbar above the note list, but this is unverified here.
- Obsidian: the Daily notes and calendar entry points (Daily notes is a core plugin; Calendar is a community plugin) are not covered by the fetched pages.
- Heptabase: where Settings and Trash live was not documented on the fetched page.

---

## 4. Command palette and keyboard-first navigation; focus/zen modes; default chrome vs on-hover

### Takeaway
A ⌘K-style command palette or search is now near-standard: Obsidian Command palette, Heptabase Cmd+K plus Cmd+O search, Tana Cmd/Ctrl+K, and Notion cmd/ctrl+K (search). Explicit focus modes are spreading: Capacities Focus Mode with a timer, Anytype's "Toggle Vault & Channel Sidebar", Tana's minimized/hidden sidebar states, Bear's editor-only view. The direction is toward less default chrome: Obsidian's ribbon is off by default in new vaults, Capacities' inspector appears on hover, and macOS Tahoe uses floating toolbars.

### Cited Findings
- **Obsidian:** when the ribbon is hidden, "you can run most of its actions from the Command palette". The sidebars toggle via the "Toggle left/right" commands. — [Obsidian Help: Ribbon](https://obsidian.md/help/ribbon); [Obsidian Help: Sidebar](https://obsidian.md/help/sidebar)
- **Heptabase:** Command Palette Cmd+K "lists quick actions and their shortcuts". Global Search is Cmd+O, searching cards, whiteboards, chats, tags, Google and YouTube, with advanced filters. — [Heptabase Wiki: User interface logic](https://wiki.heptabase.com/user-interface-logic)
- **Tana Outliner:** Cmd/Ctrl+K is used for commands such as "Reset sidebar width" and "save layout". — [Tana Outliner blog](https://outliner.tana.inc/blog/a-more-flexible-sidebar-with-resizing-and-customization); [Tana Labs](https://tana.inc/docs/tana-labs) (via search summary)
- **New Tana:** its docs name shortcuts as commands (`open-search`, `toggle-sidebar`, `quick-chat`, `open-settings`). On the web, the toggle-sidebar shortcut is taken by the browser's Save shortcut. Sidebar and panel toolbars dim when the window isn't frontmost. — [Tana: Interface](https://tana.inc/learn/features/interface)
- **Notion:** cmd/ctrl+K opens search, and cmd/ctrl+\ toggles the sidebar. — [Notion Help: Navigate with the sidebar](https://www.notion.com/help/navigate-with-the-sidebar)
- **Capacities Focus Mode:**
  - It is the circle with a dashed outline at the bottom left, and it "hides all UI elements".
  - It works on desktop and tablet and is a Pro feature.
  - On desktop it has an optional 5–60 minute timer that remembers the last duration.
  — [Capacities Docs: User interface](https://docs.capacities.io/reference/user-interface)
- **Capacities:** the floating inspector opens on hover and can be pinned open. — [Capacities Docs: User interface](https://docs.capacities.io/reference/user-interface)
- **Capacities (Release 23, 2023):** the shortcut cheat-sheet button moved to the left sidebar. — [Capacities Release 23](https://capacities.io/whats-new/release-23)
- **Anytype:** you can assign a shortcut to "Toggle Vault & Channel Sidebar" to hide both sidebars (described as focus). Keyboard shortcuts are customizable from the Vault sidebar. — [Anytype Docs: Sidebar](https://doc.anytype.io/anytype/basics/sidebar)
- **Anytype 0.42.0:** introduced a new space selector with a Ctrl+Tab switcher. — [Anytype community: New Space Selector / CTRL+Tab Switcher](https://community.anytype.io/t/new-space-selector-sidebar-ctrl-tab-switcher/22529) (thread title via search; details not verified)
- **Tana Outliner:** sidebar collapse exists for moments that need minimal visual distraction (Full → Minimized → Hidden). — [Tana Outliner blog](https://outliner.tana.inc/blog/a-more-flexible-sidebar-with-resizing-and-customization)
- **Bear:**
  - The sidebar and note list are hidden via the View menu or trackpad swipes (FAQ).
  - Beta users asked for toggle buttons on the Mac status bar because "View/Show Editor Only" is hard to reach.
  — [Bear FAQ: Hide sidebar and note list](https://bear.app/faq/hide-the-sidebar-and-note-list-on-mac-and-ipad/); [Bear beta forum](https://beta.bear.app/t/missing-status-bar-note-title-and-panel-buttons-on-mac/9554) (via search summary)
- **Logseq:** sidebar options with shortcuts show them on hover (0.9.14). — [Logseq blog 0.9.14](https://blog.logseq.com/logseq-0-9-14-better-sidebars-and-smart-merge-for-sync/)
- **macOS Tahoe 26 (Sept 2025):**
  - Apple lists "Liquid Glass toolbars and navigation across apps like Mail, Notes, Messages and more" to bring "more focus to your content".
  - A hands-on review says toolbars "have entirely disappeared; buttons float on top of the window" and the sidebar is now "a floating panel with a drop shadow" (general macOS, not Notes-specific).
  — [Apple: All New Features macOS Tahoe (Sept 2025)](https://www.apple.com/au/os/pdf/All_New_Features_macOS_Tahoe_Sept_2025_AU_Final.pdf); [MacRumors hands-on](https://www.macrumors.com/2025/06/18/macos-tahoe-26-hands-on/) (via search summary)
- **Obsidian 1.0:** the window frame became "Frameless" by default. — [Obsidian changelog 1.0.0](https://obsidian.md/changelog/2022-10-13-desktop-v1.0.0)

### Inferences
- **Keyboard-first patterns are converging:**
  - ⌘K is either the command palette (Heptabase, Tana, Obsidian via its own binding) or the search (Notion).
  - Heptabase separates the two: ⌘K for commands, ⌘O for search/open.
  - ⌘\ (Notion) or a named toggle command hides the sidebar.

  An app that wants to match user expectations should support ⌘K, and ideally separate "go to / open" from "run command".
- **"Default minimal, reveal on demand" is the clear 2023–2026 trend:** ribbon off by default (Obsidian), inspectors on hover (Capacities), mini sidebar states (Tana), auto show/hide sidebars (Anytype), floating toolbars (macOS Tahoe/Apple Notes).
- **Focus mode is becoming a named, single-control feature,** sometimes with productivity add-ons (Capacities timer). It used to be just "collapse the panels".

### Gaps
- Notion focus/full-width modes and Craft focus mode were not covered by the fetched sources.
- Whether Craft, Bear, Apple Notes or UpNote have a ⌘K-style command palette was not verified. Bear and Apple Notes rely mainly on macOS menus and shortcuts (general knowledge, unverified here).
- I found no source for the default Obsidian Command palette shortcut (commonly Cmd/Ctrl+P).

---

## 5. Layout redesigns 2023–2026: what changed and why

### Takeaway
The main redesigns of 2023–2026 all move toward a calmer, customizable, single-sidebar layout:
- consolidating "home" into the sidebar (Notion);
- letting users hide or reorder sidebar items (Notion, Craft, Tana, Anytype);
- merging spaces and chats into one switcher (Anytype Vault);
- giving the right sidebar purely contextual content (Capacities);
- adding vertical tabs and AI side panels (Heptabase, Craft);
- adopting OS-level translucent floating chrome (Apple Notes on macOS Tahoe).

AI and meetings are the most common new top-level destinations in 2025–2026.

### Cited Findings
- **Obsidian 1.0 (13 Oct 2022; just before the window, but it sets the current baseline):** "thoroughly redesigned on desktop and mobile". It brought tabs everywhere, tab stacks, a frameless window by default, an accent color picker and native menus. Mobile 1.4.1 removed the left ribbon from the mobile sidebar. — [Obsidian 1.0](https://obsidian.md/1.0); [Changelog desktop 1.0.0](https://obsidian.md/changelog/2022-10-13-desktop-v1.0.0); [Changelog mobile 1.4.1](https://obsidian.md/changelog/2022-10-26-mobile-v1.4.1/)
- **Obsidian (current docs, date of change unknown):**
  - New vaults hide the ribbon by default.
  - Settings, help and the vault switcher are in a "Vault profile" at the bottom of the left sidebar.
  - Bases (database views) can be pinned like notes.
  — [Obsidian Help: Ribbon](https://obsidian.md/help/ribbon); [Obsidian Help: Sidebar](https://obsidian.md/help/sidebar)
- **Capacities, Release 23 (27 Apr 2023), "A huge redesign":**
  - unified the design and set up a design system, so the app is "easier and more intuitive to use" and the team can ship faster;
  - the right sidebar became info-only and moved visually into the content window;
  - the object menu moved to the top right;
  - all panels became resizable.
  — [Capacities Release 23](https://capacities.io/whats-new/release-23)
- **Capacities, a later release** gave the right sidebar a makeover across all object types for a unified experience. — [Capacities Release 43](https://capacities.io/whats-new/release-43) (via search summary; date not verified)
- **Bear 2 (July 2023):** next-generation editor, pinned tags in the sidebar, redesigned tag editing panel, Note List controls, an all-new compact Info Panel with TOC and Backlinks tabs, folding, and in-note search/replace. — [Bear blog: Bear 2 is here](https://blog.bear.app/2023/07/bear-2-is-here/); [Bear FAQ: What's new in Bear 2](https://bear.app/faq/whats-new-in-bear-2/); [9to5Mac, 11 Jul 2023](https://9to5mac.com/2023/07/11/bear-2-features/); [MacStories: Bear 2.0](https://www.macstories.net/news/shiny-frog-releases-bear-2-0/)
- **Logseq 0.9.14 (18 Aug 2023):** "Better Sidebars": the left sidebar was visually integrated and shows shortcut hints on hover; right sidebar items can be collapsed, expanded and reordered. — [Logseq blog](https://blog.logseq.com/logseq-0-9-14-better-sidebars-and-smart-merge-for-sync/)
- **Logseq DB version:** the DB version (DB graphs, SQLite) is in progress, and Logseq advises a test graph and backups because data loss is possible. — [Logseq docs: DB version](https://raw.githubusercontent.com/logseq/docs/master/db-version.md) (via search summary; release status in late 2026 not verified)
- **Notion:**
  - 2.40 (11 Jun 2024) introduced a calendar-linked Home with a cap on the number of pages shown, to avoid endless scrolling.
  - In 2026, Home moved from a full page into the sidebar, which became tabbed (Home / AI chats / Meetings), with Inbox fixed at the top right.
  - Official rationale: it "puts your workspace navigation, AI threads, and notifications in one consistent, customizable place".
  — [Notion Releases 2.40](https://www.notion.com/releases/2024-06-11); [Notion Help: Sidebar](https://www.notion.com/help/sidebar)
- **Notion 3.4 (March 2026):** sidebar revamp, dashboard, tabs block, page archiving and presentation mode. — [AlternativeTo](https://alternativeto.net/news/2026/3/notion-3-4-adds-dashboard-sidebar-revamp-tabs-block-page-archiving-and-presentation-mode/)
- **Notion rollout:** the new sidebar was opt-in as of March–June 2026. — [matthiasfrank.de](https://matthiasfrank.de/en/notion-updates/ui-update-the-new-opt-in-sidebar.md)
- **Notion mobile (May 2026):** a Home tab with "home, chats, meetings and inbox one swipe away". — [Notion Releases 2026-05-04](https://www.notion.com/releases/2026-05-04) (mobile; included to show it parallels desktop)
- **Anytype 0.50 (2025):**
  - "the Vault now brings together Spaces and Chats with live previews";
  - the sidebar was split into two collapsible sections "to separate shortcuts from containers".
  — [Anytype community: Desktop 0.50.0 release](https://community.anytype.io/t/anytype-desktop-0-50-0-released-now-we-re-talking/28924) (via search summary)
- **Anytype 0.51.x (late 2025):** 0.51.1 made the Vault show/hide button always visible. — [Anytype community: 0.51.0 Space Multi-Chats & Navigation](https://community.anytype.io/t/anytype-desktop-0-51-0-space-multi-chats-navigation/29412/36) (via search summary)
- **Anytype criticism:** community members called the late-2025 navigation confusing, for example because the only way to hide the vault list is a button in the middle of the main navigation area. — [Anytype community: The navigation design is somehow confusing](https://community.anytype.io/t/the-navigation-design-is-somehow-confusing/29424) (user feedback, not official)
- **Craft:**
  - 3.3.7: sidebar redesign (spacing, colors, hierarchy, simpler space selector, folder hierarchy lines).
  - 3.4.2 (dated 4 May 2026): Customize Sidebar can hide Imagine and Shared with Me; the Assistant panel can be pinned to the right side on Mac.
  - 3.5.x: Quick Entry and Daily Notes templates.
  - 3.6.0: colors, tags, Daily Notes export.
  — [Craft 3.3.7](https://www.craft.do/blog/craft-update-3-3-7); [Craft 3.4.2](https://www.craft.do/blog/craft-update-3-4-2); [Craft 3.5.4](https://www.craft.do/blog/craft-update-3-5-4); [Craft 3.6.0](https://www.craft.do/blog/craft-update-3-6-0) (some dates on Craft's blog appear inconsistent, so order by version number)
- **Tana Outliner:** a resizable, customizable sidebar ("a more powerful command center for your day"). Top-section customization "helps new users get oriented faster". The update added mini/hidden states and live-search pins with progress rings. — [Tana Outliner blog](https://outliner.tana.inc/blog/a-more-flexible-sidebar-with-resizing-and-customization) (undated)
- **Tana, product split:** "Tana" now names an agentic meeting platform whose sidebar is meeting-centric (Home = meetings timeline, Calendar, Work). The PKM outliner continues as "Tana Outliner". — [Tana: Interface](https://tana.inc/learn/features/interface)
- **Heptabase:**
  - The current UI has a sidebar with apps on top, a vertical tab system below, and a per-tab right side panel with AI Chat.
  - Since September 2025, Chat, Card Library and Journal can be opened from anywhere.
  — [Heptabase Wiki: User interface logic](https://wiki.heptabase.com/user-interface-logic); [Heptabase newsletter 2025-09-12](https://wiki.heptabase.com/newsletters/2025-09-12) (via search summary)
- **Apple Notes on macOS Tahoe 26 (Sept 2025):** Liquid Glass toolbars and navigation (translucent, floating sidebar and toolbar buttons). Notes gained Markdown import/export and call recordings with transcripts from the Phone app. — [Apple: All New Features macOS Tahoe](https://www.apple.com/au/os/pdf/All_New_Features_macOS_Tahoe_Sept_2025_AU_Final.pdf); [Apple Newsroom, June 2025](https://www.apple.com/ph/newsroom/2025/06/macos-tahoe-26-makes-the-mac-more-capable-productive-and-intelligent-than-ever); [MacRumors](https://www.macrumors.com/2025/06/18/macos-tahoe-26-hands-on/) (via search summary)

### Inferences
- **Why apps redesign:**
  - (a) Feature sprawl. Capacities cites unifying the design once the app "reached a size"; Notion folds Home, AI and notifications into one place.
  - (b) Onboarding and customization. Tana's top-section customization is meant to help new users; Craft and Notion let users hide items.
  - (c) AI and meetings as new pillars. Notion's AI chats and Meetings tabs, new Tana's meeting-centric Home, Heptabase Chat and Craft's pinnable Assistant all show this.
  - (d) Calm, content-first chrome: Obsidian's hidden ribbon, macOS Liquid Glass, hover inspectors.
- **Notable divergences:**
  - Heptabase puts tabs in the sidebar (vertical, Arc-like) and treats whiteboards as tabs.
  - Anytype keeps a two-column navigation (Vault rail + Channel sidebar). Its community found this confusing in late 2025.
  - Obsidian remains the most configurable (ribbon, two plugin-driven sidebars, tab groups, stacks, saved workspaces).
  - Apple Notes, Bear and UpNote keep the three-pane email-client layout with a note list.
  - New Tana has pivoted away from note-taking toward meetings, so the classic Tana PKM layout now belongs to "Tana Outliner".
- **Pattern risk:** Notion's and Anytype's 2025–2026 changes were rolled out gradually (opt-in) or drew criticism. Large navigation redesigns in PKM apps are sensitive for users with strong muscle memory.

### Gaps
- **Craft 3:** I could not find the official announcement, launch date, or redesign rationale. The /v3 page is marketing only, with reviews dated 2025-09 to 2026-01.
- **Notion:** I could not confirm whether the tabbed sidebar became the default for everyone by late 2026, or which exact version introduced it (AlternativeTo says 3.4, March 2026).
- **Obsidian:** I did not identify which 1.x release introduced the "Vault profile" and the hidden-by-default ribbon, or any 2024–2026 layout changes beyond Bases.
- **Logseq:** the DB version's final desktop layout and release status as of late 2026 are unverified.
- **Apple Notes:** any macOS 27 (2026) changes are not covered. The Tahoe details are generic to macOS, not Notes-specific.
- **Reflect and UpNote:** I found no evidence of layout redesigns between 2023 and 2026. Coverage of these two is thin and relies on help pages and third-party reviews.
- **Source integrity:** one UpNote help-center search result contained embedded text asking the reader to make an HTTP request. It was ignored, and only help-page facts corroborated by the page titles were used.
