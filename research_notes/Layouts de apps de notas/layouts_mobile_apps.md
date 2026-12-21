# Mobile layouts of note-taking / PKM apps (iOS and Android), as of late 2026

Scope: Notion, Obsidian, Craft, Bear, Apple Notes, Google Keep, Capacities, Anytype, Logseq, UpNote, Reflect, plus OneNote. Phones first, tablets second. Research date: 2026-12-14.

Reliability: Obsidian has the most detailed and current official changelogs (through mobile v1.16.1, 9 Dec 2026). Notion, Capacities, Google Keep and Apple Notes have official or high-quality coverage from 2025–2026. Craft, Reflect, Logseq and Anytype are only partly documented. UpNote and OneNote rely on undated help pages. I found nothing on Samsung Notes. Where a claim comes from a search-result snippet rather than a fetched page, it is marked "(snippet only)".

---

## 1. Navigation structure: bottom tabs vs drawer vs stack; tab count and labels; FAB / quick capture; where search lives

### Takeaway
No single pattern dominates. **Notion, Capacities, Logseq (DB/iOS) and Anytype use a bottom bar with 3–6 items.** **Google Keep and UpNote use a drawer plus a FAB / centred "new" button.** **Apple Notes and Bear use a pure stack (folders/sidebar → list → note).** **Obsidian is a hybrid:** a single note fills the screen, with a configurable bottom navigation bar, a tab switcher and left/right swipe-in sidebars. Since 2025–26 search has been moving to the bottom of the screen, as in Apple Notes on iOS 26, Capacities, Notion and Anytype.

### Cited Findings

**Notion**
- The help center (undated, © 2026) describes a bottom navigation bar that is "always present" with four items: 🏠 Home (Shared / Private / Favorites sections, as on desktop), 🔍 Search, 📥 Inbox and 📝 New page. A workspace switcher opens from the workspace name at the top of Home — [Notion Help: Workspaces on mobile](https://www.notion.com/help/workspaces-on-mobile)
- Release "A new home on mobile" (4 May 2026): "Now your home, chats, meetings, and inbox are just one swipe away" with a new home tab. It does not say where the tabs sit — [Notion Releases 2026-05-04](https://www.notion.com/releases/2026-05-04)
- A third-party tracker (Matthias Frank, dated 29 Apr 2026) says the new tabbed navigation bar sits **at the top** of the app, with icons for Home, AI Chats, Meeting Notes (Calendar) and Inbox. The goal is to move "from a static list-view" to a dashboard and cut "taps to task" — [Matthias Frank: new tabbed mobile navigation](https://matthiasfrank.de/en/notion-updates/new-tabbed-mobile-navigation/)
- **Conflict:** The help center still describes Inbox in the bottom bar, while the 2026 change puts Inbox in a swipeable top tab set. The help page may be stale, or both may coexist (a top swipe-tab strip inside Home plus a bottom bar). I could not verify this from screenshots.

**Obsidian** (the most detailed official record)
- Mobile 1.11.0 (10 Dec 2025): "The entire interface has been refreshed". Navigation now auto-hides while scrolling down, and the "sidebar navigation for switching sidebar tabs and actions" was moved to the bottom "for better ergonomics" — [Obsidian changelog mobile 1.11.0](https://obsidian.md/changelog/2025-12-10-mobile-v1.11.0/)
- Mobile 1.11.6 (Jan 2026) added a "Floating navigation" appearance option, where navigation buttons float over content instead of being anchored. Mobile 1.11.7 (Feb 2026) added "Full screen", which hides interface elements while reading and is on by default (snippet only, via changelog search results) — [1.11.6](https://obsidian.md/changelog/2026-01-26-mobile-v1.11.6/); [1.11.7](https://obsidian.md/changelog/2026-02-05-mobile-v1.11.7)
- Mobile 1.16.0 (2 Dec 2026): "Obsidian on iOS and Android 12+ phones now uses native buttons, menus, alerts, sheets, notices, and search fields". The Native interface is on by default and can be turned off in Settings → Interface. "Pin" moved into the tab switcher on phones. Sidebar view buttons moved into a "More options" menu — [Obsidian changelog mobile 1.16.0](https://obsidian.md/changelog/2026-12-02-mobile-v1.16.0/)
- Mobile 1.16.1 (9 Dec 2026): **Settings → Interface → Navigation lets users choose and reorder the bottom-bar buttons and add any command.** Buttons that do not fit go into a "•••" overflow menu. The "+" menu now includes Quick Capture. On phones, the Tabs button (not More options) closes tabs. On Android, the floating toolbar has back and forward buttons — [Obsidian changelog mobile 1.16.1](https://obsidian.md/changelog/2026-12-09-mobile-v1.16.1)
- Quick capture outside the app (1.11.0): iOS Lock Screen / Control Center / Home Screen widgets ("Create a new note", "Open daily note", "Open search"), Shortcuts / Siri capture, and Spotlight quick actions. Android gets widgets (Open Note, New Note, Search, Daily Note), a Quick Settings tile and app-icon shortcuts — [1.11.0](https://obsidian.md/changelog/2025-12-10-mobile-v1.11.0/)

**Capacities**
- The phone app has a **bottom tab bar with 4–6 tabs** depending on plan and settings: Home (Space Overview), Calendar & Daily Note, Tasks (if enabled), Create (+), Explore (AI, if enabled) and Search (Find). The "+" tab opens a Create sheet (Page, Task, object types, Quick note, Dictate, Record audio, Take photo, Select file, Paste). Long-press + makes a new Page. Long-press Calendar starts a quick note. Tapping Home again opens the space switcher. The docs describe no separate mobile sidebar: Home *is* the overview — [Capacities docs: Mobile](https://docs.capacities.io/reference/mobile)
- Release 68 ("2.0") says Home and Search now open as real pages from the tab bar (snippet only) — [Capacities Release 68](https://www.capacities.io/whats-new/release-68)

**Anytype**
- The mobile docs say the home screen shows the user's **widgets**, with 3 options at the bottom: Search, New Object (+) and Profile (snippet only; the docs live under versioned `~/changes/` URLs and the fetch returned HTTP 500, so this may be outdated) — [Anytype docs: mobile navigation](https://doc.anytype.io/anytype-docs/~/changes/Neyab4RH6BzDN6zih5pu/mobile/navigation); [Anytype docs: Sidebar & Widgets](https://doc.anytype.io/anytype-docs/basics/vault-and-key/customize-and-edit-the-sidebar)

**Logseq (DB version)**
- The changelog for 26 Oct – 15 Nov 2025 says "Native bottom tabs introduced for iOS" and "Hide bottom tabs when sheet has been opened". The tab labels are not listed — [Logseq DB changelog (post 32)](https://discuss.logseq.com/t/logseq-db-changelog/30013/32)
- A later release reportedly redesigned the iOS UI with native UIKit components, replacing the web-based "Silk" framework. A Sept 2025 release added capture from the lock screen, home-screen widgets and Siri shortcuts without opening the app (snippet only) — [Logseq DB changelog](https://discuss.logseq.com/t/logseq-db-changelog/30013/30?u=danzu)

**Google Keep (Android)**
- After the Material 3 Expressive redesign (rolled out July–Aug 2025), the layout is: a thicker top search bar ("Search Keep") flanked by the **hamburger (navigation drawer, unchanged)** and the profile picture, then a column switcher and "Sort by" row. A **FAB in the corner** expands to Audio, Image, Drawing, List and Text, with icons now shown before labels. Inside a note, a bottom toolbar holds "+", colour/background and formatting in circles. Pin / reminder / archive sit top-right — [9to5Google, 21 Aug 2025](https://9to5google.com/2025/08/21/google-keep-material-3-expressive-redesign/)
- Keep tested a floating bottom bar in 2024 before settling on a FAB-only bottom. Sources disagree on whether the old bottom bar was fully removed — [9to5Google, Mar 2024](https://9to5google.com/2024/03/21/google-keep-floating-bottom-bar/); [Android Authority](https://www.androidauthority.com/google-keep-material-3-3642142/)

**Apple Notes (iOS 26, Sept 2025)**
- The structure is a stack (Folders → note list → note). Search moved to an always-visible field **at the bottom**, next to the compose button, replacing pull-down-to-reveal search. On opening a note, the search bar "shape-shifts" (Liquid Glass) into the formatting toolbar — [9to5Mac: everything new in Notes in iOS 26](https://9to5mac.com/2025/10/16/heres-everything-new-for-apple-notes-in-ios-26/); [MacRumors iOS 26 Notes guide](https://www.macrumors.com/guide/ios-26-notes-app-reminders-app/); [MacStories iOS 26 review: toolbars and tab bars](https://www.macstories.net/stories/ios-and-ipados-26-the-macstories-review/3)
- Some users find bottom search unintuitive and complain about the low contrast of Liquid Glass — [SlashGear: moving the search bar to the top in iOS 26](https://www.slashgear.com/1975163/can-you-move-search-bar-to-top-ios-26)

**Bear (Apple-only)**
- The structure is a stack: Sidebar (tags) → Note list → Editor, with gestures for moving between them. I found no evidence of an Android release — [Bear FAQ: Quickly navigate notes on iOS](https://bear.app/faq/quickly-navigate-notes-on-ios/); [Bear community: sidebar smoothness](https://community.bear.app/t/smoothness-of-b2-0-side-bar/11415)

**Craft (iOS-first)**
- Craft 3.1.6 (July 2025) redesigned iPhone navigation with "a customizable top widget on iPhone" and a new central "Me" section for settings. The article does not say whether it uses a tab bar or a sidebar — [AlternativeTo: Craft 3.1.6](https://alternativeto.net/news/2025/7/craft-3-1-6-adds-navigation-redesign-email-integration-search-upgrades-and-more)
- A Craft blog post (snippet dated 10 Aug 2026) mentions a Daily-note "Today" tab title that refreshes at midnight and a "+" button for the task section on iPhone (snippet only) — [Craft blog: update 3.5.4](https://www.craft.do/blog/craft-update-3-5-4)

**UpNote**
- Uses a drawer: swipe right from the left edge of the note-list screen opens the sidebar (notebooks, with "+" next to NOTEBOOKS). New notes come from a **round blue button at the bottom centre** of the note list — [UpNote help: Create a new note](https://help.getupnote.com/new-to-upnote/create-a-new-note); [UpNote help: hide and show notebooks](https://help.getupnote.com/organize-and-manage-notes/organize-with-notebooks/hide-and-show-notebooks)

**Reflect**
- The changelog says opening the mobile app now goes straight to the day's Daily Note, and that the iOS app got a "fresh new redesign" with an updated text-editing menu (snippet only; the roadmap page failed with an SSL error) — [Reflect changelog](https://reflect.app/changelog); [Reflect roadmap: new mobile app design](https://roadmap.reflect.app/changelog/new-mobile-app-design)

**Microsoft OneNote**
- On iPhone, the Home tab shows a grid of recent notes by default. A "+" button creates a page in Quick Notes; long-press offers photo, audio note, task or sticky note. The "..." menu offers Filter/Sort and List view (rolled out from build 16.81, undated) — [Microsoft Support: New Home experience in OneNote for iPhone](https://support.microsoft.com/onenote/new-home-experience-in-onenote-for-iphone)
- The Android refresh (2022, **old**) made Home the default tab, with a bottom "Quick Capture Bar" for Text, Ink, Voice and Camera — [Microsoft Tech Community, 2022](https://techcommunity.microsoft.com/blog/microsoft_365blog/refreshing-the-onenote-app-on-android-mobile/3566011); [Windows Central](https://www.windowscentral.com/microsoft/microsoft-unveils-new-onenote-app-refresh-for-android-smartphones)

### Inferences
- Summary grid (sourced above):

| App | Primary structure | Bottom bar items | Create / capture | Search location |
|---|---|---|---|---|
| Notion | Bottom bar + (2026) swipeable top tabs | Home, Search, Inbox, New page (help center) | 📝 in bottom bar | Bottom bar |
| Obsidian | Single-note canvas + swipe sidebars + configurable bottom nav | User-configurable since 1.16.1, overflow "•••" | "+" menu (incl. Quick Capture), widgets | Search view (sidebar/command), widgets |
| Capacities | Bottom tab bar | 4–6: Home, Calendar, Tasks, +, Explore, Search | "+" tab sheet | Bottom tab |
| Anytype | Widgets home + bottom bar | 3: Search, +, Profile (possibly dated) | "+" | Bottom |
| Logseq DB | Native bottom tabs (iOS) | Labels not confirmed | Widgets / Siri capture | Unconfirmed |
| Google Keep | Drawer + top search + FAB | None (FAB only) | FAB → Audio / Image / Drawing / List / Text | Top bar |
| Apple Notes | Stack | Search + compose | Compose at bottom | Bottom (iOS 26) |
| Bear | Stack (sidebar → list → editor) | n/a | Not researched | Not researched |
| UpNote | Drawer + list | Centred round "new note" button | Bottom centre | Not confirmed |
| OneNote | Home tab (recents grid) | Not confirmed | "+" / Quick Capture bar | Not confirmed |

- Apps built around **objects / databases / AI** (Notion, Capacities, Anytype) favour bottom tab bars with a central "+" or create item. **List-of-notes** apps (Keep, UpNote, Apple Notes, Bear) favour drawer or stack plus one primary create button. **File/vault** apps (Obsidian) favour maximising the single note, with chrome that is hidden and configurable.
- 2025–26 trend: native-OS chrome replacing web/hybrid chrome (Obsidian 1.16 "Native interface", Logseq UIKit tabs, Apple Liquid Glass), and search moving to the bottom.

### Gaps
- I did not get screenshot-level confirmation of Notion's current (late 2026) bottom bar contents after the May 2026 "home tab" change, or of whether Search and New page are still in a bottom bar.
- Logseq iOS tab labels and Logseq Android layout are not documented in the sources I found.
- Anytype's current mobile bottom bar may have changed. The official docs fetch failed (HTTP 500), and the docs cover several versions.
- Craft's actual iPhone bottom/tab structure is not confirmed. Bear's create button and search placement were not researched in depth.
- Samsung Notes: no relevant sources found.
- Apple Notes under iOS 27 (expected Sept 2026): not researched. iOS 26 data may be one release old.

---

## 2. What opens on launch

### Takeaway
There are three camps. **Daily-note-first:** Reflect, and Obsidian or Capacities when configured. **Home/dashboard-first:** Notion's 2026 Home, OneNote's Home grid, Anytype's widgets, Capacities' Space Overview. **List-first:** Keep and UpNote's note grid or list, and Apple Notes / Bear, which restore the last list or note. Obsidian is configurable via "Default file to open" and otherwise restores the last workspace.

### Cited Findings
- Reflect: "opening the mobile app now takes you straight to that day's Daily Note" (snippet only) — [Reflect changelog](https://reflect.app/changelog)
- Obsidian: a 1.16.0 fix says "The daily note no longer opens late on phones when it's the Default file to open and no template is set". This confirms daily note can be the launch file via the "Default file to open" setting — [Obsidian 1.16.0](https://obsidian.md/changelog/2026-12-02-mobile-v1.16.0/)
- Obsidian: "obsidian:// links, widgets, and Shortcuts now work when no vault is open… showing as 'Pending action'" — [Obsidian 1.16.0](https://obsidian.md/changelog/2026-12-02-mobile-v1.16.0/)
- Notion: per Matthias Frank, after updating, the tabs (Home, AI Chats, Meetings, Inbox) "appear at the top on launch". The official release only says "a new home tab" — [Matthias Frank](https://matthiasfrank.de/en/notion-updates/new-tabbed-mobile-navigation/); [Notion 2026-05-04](https://www.notion.com/releases/2026-05-04)
- OneNote iPhone: "by default… the Home tab will show you a grid view of your recent notes" — [Microsoft Support](https://support.microsoft.com/onenote/new-home-experience-in-onenote-for-iphone). OneNote Android (2022) defaults to the Home tab — [Windows Central](https://www.windowscentral.com/microsoft/microsoft-unveils-new-onenote-app-refresh-for-android-smartphones)
- Capacities: the docs don't state the launch screen. Home = Space Overview, and a single tap on Calendar opens the last opened daily note while a double tap opens today's — [Capacities docs: Mobile](https://docs.capacities.io/reference/mobile)
- Anytype: the home screen is the widgets view (snippet only) — [Anytype docs: mobile widgets](https://doc.anytype.io/anytype-docs/~/changes/Neyab4RH6BzDN6zih5pu/mobile/widgets)

### Inferences
- Even when the launch screen is a list or home, "daily note" is typically one tap away (Capacities Calendar tab, Obsidian widgets and shortcuts, Craft "Today" tab). That one-tap shortcut seems to matter more than which screen opens first.

### Gaps
- No primary source found for launch behaviour of Apple Notes, Bear, Keep, UpNote, Craft or Logseq (Logseq desktop opens Journals; mobile is unconfirmed).

---

## 3. Gestures: edge swipes for sidebars, list swipe actions, conflicts with Android (predictive) back and the iOS back swipe

### Takeaway
Edge-swipe sidebars (Obsidian, UpNote, Bear) are the most conflict-prone pattern. Android's gesture navigation reserves inward swipes from **both** side edges for Back, and apps can't fully opt out. Obsidian users report sidebars opening by accident and Back firing instead of an in-app swipe. Mitigations seen: two-finger swipes for history navigation (Bear, Obsidian), swiping along the bottom bar (Obsidian 1.16.1), explicit back/forward buttons (Obsidian's Android floating toolbar), and narrower trigger zones.

### Cited Findings
- Android: "The new system gesture for back is an inward swipe from either the left or the right edge of the screen. This might interfere with app navigation elements in those areas" — [Android Developers: Ensure compatibility with gesture navigation](https://developer.android.com/guide/navigation/gesturenav)
- Obsidian Android bug: swiping from the edge to close the keyboard triggered OS Back and returned to the previous file. The reporter asked for a smaller swipe-detection area while the keyboard is open — [Obsidian forum: previous file opens when trying to close keyboard on Android](https://forum.obsidian.md/t/previous-file-opens-when-trying-to-close-keyboard-on-android/110311)
- Obsidian: users report sidebars opening too easily and ask that they open only when the swipe starts at the screen edge — [Obsidian forum: reduce sensitivity of swipe to open sidebar](https://forum.obsidian.md/t/ios-reduce-sensitivity-of-swipe-to-open-sidebar-gesture/90544); [Unintentional sidebar triggering on mobile](https://forum.obsidian.md/t/unintentional-sidebar-triggering-on-mobile/108308)
- The same pattern shows up elsewhere: in the Wikipedia app, an edge swipe meant to open the contents drawer triggers Back instead — [Wikimedia Phabricator T393290](https://phabricator.wikimedia.org/T393290)
- Obsidian 1.16.1: tabs switch by "swip[ing] sideways along the bar at the bottom of the screen". "Two-finger swipes to go back or forward now preview the destination page". Pulling down from the top of a note runs the configurable "Pull-down command" (renamed from "Quick Action"). Press-and-hold on a file gives Rename / Move / Delete. On Android the floating toolbar has back and forward buttons — [Obsidian 1.16.1](https://obsidian.md/changelog/2026-12-09-mobile-v1.16.1)
- Obsidian 1.16.0: "Swiping from the screen edge or pressing Back on Android in the Display menu returns to the previous page". The pull-down action shows a filling ring as you pull. Settings menus "follow your swipe, and let you swipe back mid-animation" — [Obsidian 1.16.0](https://obsidian.md/changelog/2026-12-02-mobile-v1.16.0/)
- Obsidian 1.11.0: "Improved behavior of swipe gestures, content will no longer scroll when you start swiping". Double-tap switches reading → editing — [Obsidian 1.11.0](https://obsidian.md/changelog/2025-12-10-mobile-v1.11.0/)
- Bear (iOS): two-finger swipe from any screen edge moves through note history (right = previous note, down = top of note). On iPad landscape, a swipe left hides the sidebar and a second swipe hides the note list — [Bear FAQ: Quickly navigate notes on iOS](https://bear.app/faq/quickly-navigate-notes-on-ios/); [Bear FAQ: hide sidebar and note list](https://bear.app/faq/hide-the-sidebar-and-note-list-on-mac-and-ipad/)
- Bear 2.0: users noticed stutter when swiping to reveal the sidebar/tag pane — [Bear community thread](https://community.bear.app/t/smoothness-of-b2-0-side-bar/11415)
- UpNote: sidebar opens by swiping right from the left edge of the note list. Long-press a notebook for "Hide from Sidebar" — [UpNote help](https://help.getupnote.com/new-to-upnote/create-a-new-note)
- Capacities: swipe left/right switches between Daily note, Tasks and Timeline. Long-press a block selects it ("Swiping does not select blocks"). The tab bar hides during block selection — [Capacities docs: Mobile](https://docs.capacities.io/reference/mobile)
- Notion: a UX case study argues that, unlike Slack or Reddit where a swipe opens the menu, Notion users must tap a breadcrumb that opens "a separate screen to navigate the clunky folder branch" (date unclear) — [tenten.co Notion redesign case study](https://tenten.co/insight/?p=9141)

### Inferences
- Pattern to copy: keep one-finger edge swipes for OS back (iOS and Android). Use in-content horizontal swipes (Capacities date pages), swipes along the bottom bar (Obsidian) or two-finger gestures (Bear, Obsidian) for app-level navigation, and always offer a visible button.
- I found no evidence that any of these apps has published predictive-back *animations* for its own sidebars. Obsidian's "swipe back mid-animation" in Settings is the closest.

### Gaps
- No source found on list-item swipe actions (archive/delete/pin) for Notion, Keep, UpNote, Apple Notes or Anytype in 2026.
- No Logseq-, Notion- or Anytype-specific reports on Android predictive-back conflicts.

---

## 4. Editor chrome: keyboard accessory toolbars, slash / "+" menus, formatting bars, hiding chrome while typing

### Takeaway
Every app studied puts a horizontally scrolling **toolbar above the keyboard**. The trend is toward **configurable** toolbars (Obsidian 1.16.1) and **context-aware** ones (Obsidian contextual buttons, Apple Notes' adaptive toolbar). Notion mobile replaces "/" with a "+" button in the accessory bar. Chrome auto-hides while scrolling or typing: Obsidian's Full screen and auto-hiding nav, Capacities hiding its tab bar when the keyboard is open, Apple Notes morphing search into the formatting bar.

### Cited Findings
- Notion: when editing, a toolbar sits above the keyboard. "+" opens block types and "replaces the `/` command functionality on desktop". The bar also offers @-mention, comment, image, delete, indent, text colour/highlight and duplicate, reached by scrolling sideways — [Notion Help: Workspaces on mobile](https://www.notion.com/help/workspaces-on-mobile)
- Obsidian 1.16.1: "Choose and reorder buttons above the keyboard in Settings → Interface → Editor toolbar". Contextual buttons appear in lists, tables, code blocks and callouts. "More toolbar options" became "Commands". Long-press Add link reveals embed/external link. Insert template is available for title and properties. On tablets and open foldables, the formatting keyboards keep keys grouped in the middle — [Obsidian 1.16.1](https://obsidian.md/changelog/2026-12-09-mobile-v1.16.1)
- Obsidian 1.16.0: the Command list in the editing toolbar gained a search field. "The header and status bar now hide while typing in landscape mode". With Floating navigation, the note shows behind the editing toolbar "instead of a blank band". Full screen hides navigation while scrolling — [Obsidian 1.16.0](https://obsidian.md/changelog/2026-12-02-mobile-v1.16.0/)
- Obsidian 1.16.1 (Native interface, iPhone): find-and-replace in a panel above the keyboard — [Obsidian 1.16.1](https://obsidian.md/changelog/2026-12-09-mobile-v1.16.1)
- Capacities: an editing menu above the keyboard mirrors the desktop commands (`@`, `+`). The link menu stays above the keyboard while typing a link. The block-selection action panel includes Indent. The **tab bar hides while the keyboard is open**. The docs don't mention slash commands; `#` at the end of a block makes a new object — [Capacities docs: Mobile](https://docs.capacities.io/reference/mobile)
- Apple Notes iOS 26: the toolbar above the keyboard is adaptive, putting the most relevant tools first, and can be swiped through in full. The bottom search bar morphs into the formatting toolbar when a note opens — [9to5Mac: iOS 26 Notes adds a clever new way to use its tools](https://9to5mac.com/2025/10/10/ios-26s-notes-app-adds-a-clever-new-way-to-use-its-many-tools/); [9to5Mac](https://9to5mac.com/2025/10/16/heres-everything-new-for-apple-notes-in-ios-26/)
- Google Keep: the in-note bottom toolbar has "+", colour/background and formatting in circular containers, with an overflow pill — [9to5Google](https://9to5google.com/2025/08/21/google-keep-material-3-expressive-redesign/)
- Logseq: Nov 2025 fix "no bottom tabs and editor bar on iPad", which confirms an editor bar exists — [Logseq DB changelog](https://discuss.logseq.com/t/logseq-db-changelog/30013/32)
- Reflect: the iOS redesign includes an updated text-editing menu (snippet only) — [Reflect roadmap](https://roadmap.reflect.app/changelog/new-mobile-app-design)

### Inferences
- On phones, the "+" (insert) button in the keyboard toolbar is the standard substitute for a slash menu, in Notion explicitly and in Capacities as `+`/`@`. Typing "/" is not relied on as the main way to insert blocks.
- Hiding the bottom navigation while the keyboard is up (Capacities, and Obsidian's chrome in landscape) is the norm. Editing chrome replaces navigation chrome.

### Gaps
- Bear, Craft, Anytype, UpNote and OneNote keyboard toolbars were not verified in 2026 sources.

---

## 5. Tablets and foldables: when apps switch to sidebar / split view

### Takeaway
Tablet layouts generally switch to persistent or pinnable sidebars and multi-column list + editor views (Bear, Apple Notes, Obsidian). Obsidian is the only app with documented, recent foldable-specific work: "iPhone Duo" support (Dec 2026), switching phone ↔ tablet layout on window resize, and centred toolbars. No app documents a numeric breakpoint.

### Cited Findings
- Obsidian 1.16.0: "Obsidian now supports iPhone Duo folded and unfolded, with navigation in the vertical bar", plus side-by-side sidebars and split panes. "The layout now switches between phone and tablet after resizing the window with the keyboard open". "Show tab switcher" is available on tablet — [Obsidian 1.16.0](https://obsidian.md/changelog/2026-12-02-mobile-v1.16.0/)
- Obsidian 1.11.2 (Dec 2025): on tablets, "The tab menu and view actions now appear at the top to better mirror the desktop experience" (desktop-like, versus bottom on phones). 1.11.1 mentions a "pinned sidebar" on tablet. 1.11.0 centre-aligns the toolbar on tablets — [Obsidian 1.11.2](https://obsidian.md/changelog/2025-12-23-mobile-v1.11.2/); [1.11.1](https://obsidian.md/changelog/2025-12-12-mobile-v1.11.1/); [1.11.0](https://obsidian.md/changelog/2025-12-10-mobile-v1.11.0/)
- Obsidian 1.16.1: on an open iPhone Duo, or iPad when both sidebars don't fit, tapping while one sidebar is open no longer opens the other. On phones other than iPhone Duo, bottom-bar buttons that don't fit go into an overflow menu — [Obsidian 1.16.1](https://obsidian.md/changelog/2026-12-09-mobile-v1.16.1)
- Bear on iPad: the three-column layout (Sidebar | Note list | Editor) collapses with swipes in landscape — [Bear FAQ](https://bear.app/faq/hide-the-sidebar-and-note-list-on-mac-and-ipad/)
- Capacities: the only documented tablet difference is that gallery, wall, table and embed views are available on tablet and desktop but not on phone. There is a separate tablet reference page with a "Today" action — [Capacities docs: Mobile](https://docs.capacities.io/reference/mobile); [Capacities docs: Tablet](https://docs.capacities.io/reference/tablet)
- Logseq: "Fix no bottom tabs and editor bar on iPad" (Nov 2025), meaning iPad uses the bottom-tab pattern too, at least in that build — [Logseq DB changelog](https://discuss.logseq.com/t/logseq-db-changelog/30013/32)

### Inferences
- Obsidian's model (phone: bottom-aligned controls, tablet: desktop-like top controls with pinnable sidebars, layout re-evaluated on resize) is the most explicit documented split between phone and tablet chrome. It's a good reference for foldables.

### Gaps
- No breakpoints (dp / pt widths) are documented for any app.
- Notion, Google Keep, Anytype, Craft and Samsung Notes tablet / foldable behaviour was not found in current sources. Samsung Notes (likely the most relevant for Android foldables) is an unfilled gap.

---

## 6. Known user complaints and praise about mobile navigation

### Takeaway
**Notion's** recurring complaints are slowness, especially uncached database pages, and clunky hierarchy navigation; the 2026 Home-tab redesign targets "taps to task". **Obsidian's** 1.11 redesign (auto-hiding, floating nav) drew forum pushback as a "regression". Obsidian answered with toggles (Floating navigation, Full screen) and, in Dec 2026, fully configurable bottom and editor toolbars. **Apple Notes'** move of search to the bottom divided users.

### Cited Findings
- Obsidian forum (Jan 2026): "The new floating and auto-hiding mobile navigation bar is a major regression in usability". Users asked for an option to restore the fixed bottom bar. Threads were later marked solved after on/off toggles shipped — [Obsidian forum: floating nav has heavy impact on daily workflow](https://forum.obsidian.md/t/mobile-ui-change-floating-nav-has-heavy-impact-on-daily-workflow-request-option-for-fixed-bottom-nav/110876); [Option to restore former fixed bottom navigation bar](https://forum.obsidian.md/t/mobile-ui-option-to-restore-former-fixed-bottom-navigation-bar/110879)
- Obsidian forum: a user asked whether hiding interface elements while scrolling can be disabled. A CSS snippet kept the bottom bar visible but not the header — [Obsidian forum: disable hiding interface elements when scrolling](https://forum.obsidian.md/t/is-there-a-way-to-disable-hiding-interface-elements-when-scrolling/110104)
- Obsidian: complaints about over-sensitive sidebar swipes and conflicts with Android Back (see section 3) — [forum](https://forum.obsidian.md/t/ios-reduce-sensitivity-of-swipe-to-open-sidebar-gesture/90544)
- Notion: a personal blog reports uncached database pages loading so slowly that "I sometimes end up clicking the card 4-5 times before it actually opens" — [nerdymomocat: My annoyances with Notion](https://nerdymomocat.github.io/posts/my-annoyances-with-notion)
- Notion: a UX case study based on interviews with 10 colleagues criticises breadcrumb-to-separate-screen hierarchy navigation versus swipe-to-menu in Slack or Reddit — [tenten.co case study](https://tenten.co/insight/?p=9141)
- Notion: an aggregator article calls Notion mobile the most criticised app in its category, a "read-only viewer" with slow editing (low reliability, generic editorial) — [unstar.app: what power users complain about (2026)](https://unstar.app/blog/productivity-app-reviews-what-power-users-complain-about-2026)
- Notion positive / official: the 2026 redesign aims to reduce "taps to task", letting users reach AI chats or their schedule "without opening the sidebar" — [Matthias Frank](https://matthiasfrank.de/en/notion-updates/new-tabbed-mobile-navigation/)
- Apple Notes iOS 26: users ask how to move the search bar back to the top. There are complaints about the bottom placement and Liquid Glass contrast — [SlashGear](https://www.slashgear.com/1975163/can-you-move-search-bar-to-top-ios-26); [Apple Discussions thread](https://discussions-kr-prz.apple.com/en/thread/256137412)
- Bear 2.0: some users report the sidebar-reveal swipe feels less smooth than in Bear 1 — [Bear community](https://community.bear.app/t/smoothness-of-b2-0-side-bar/11415)

### Inferences
- Users strongly prefer **stable, predictable** navigation chrome over maximum screen space. Obsidian's path (auto-hide → backlash → toggles → full configurability) suggests shipping auto-hide as an option rather than the default, or making it trivially reversible.
- Perceived speed (time to open a page) drives Notion's reputation on mobile more than layout does.

### Gaps
- I did not reach Reddit threads directly (r/Notion, r/ObsidianMD). The complaints above come from official forums, blogs and aggregators.
- No user-sentiment data found for Capacities, Anytype, Logseq (new native mobile), Craft, UpNote, Reflect or Samsung Notes navigation.
- No reaction yet found to Obsidian 1.16's "Native interface" (released 2–9 Dec 2026, too recent).
