# pore. — current interface layout and navigation (desktop and mobile), from the codebase

Scope: working tree of branch `fix/security-hardening` (HEAD `b28bd9c`, December 2026). All facts come from reading the code. Links are relative to this file (`../../` = repo root), and line numbers are approximate to ±2. Nothing was run in a browser, so the visual claims come from the CSS and JSX only.

Two widths drive the layout. "Mobile" means `window.innerWidth <= 767` (`isMobileScreen`). "Narrow" means `< 900` (`isNarrowScreen`). Most phone CSS uses `@media (max-width: 767px)`, which has 15 blocks in `index.css`. There are also secondary breakpoints at 960, 900, 760, 720, 700, 680, 640, 560, 520, 440 and 1180 px. — [App.tsx L488-493](../../src/App.tsx#L488); [index.css](../../src/index.css)

---

## Q1. What are the regions of the desktop layout, and how do they open, close and resize? What does the activity rail contain?

### Takeaway
The desktop layout follows a VS Code-style activity bar. There is a dark 64 px **icon rail**, then a rounded "stage card" that holds the **side panel**. The side panel shows one of 4 views: Páginas, Buscar, Galeria or Arquivos. Next to it is the **main workspace**, which stacks a top bar, an optional tab bar, banners, the page itself, and an optional footer bar. An optional **secondary pane** on the right shows a second note or a study PDF. Nothing can be resized by dragging. The side panel width is a Settings slider (220–380 px), and the secondary pane has a fixed CSS width.

### Cited Findings
**Shell and rail**
- The root is `div.app-shell`. When the rail is shown it gets `app-shell--rail` (plus `--rail-labels`), and the rail is rendered only if `showRail = !isMobileScreen && !focusMode`. A comment says: "The rail replaces the sidebar's own shortcuts on desktop; phones keep the bottom nav, and focus mode hides all chrome." — [App.tsx L3203-3218](../../src/App.tsx#L3203)
- The rail is dark in both themes (`--rail-bg: #0c0c0d`, `#000000` in dark theme). It is 64 px wide, or 72 px with labels. The content sits in `.app-stage`, a card with a 14 px radius and an 8 px inset (`padding: 8px 8px 8px 0`). — [index.css L20065-20107](../../src/index.css#L20065), [index.css L21669-21672](../../src/index.css#L21669)
- The rail has 3 groups, top to bottom. — [AppRail.tsx L195-318](../../src/components/AppRail.tsx#L195)
  1. **Side-panel views** (`aria-label="Painel lateral"`). **Páginas** (`Ctrl+\`) and **Buscar** (`Ctrl+Shift+B`) are always present. **Galeria** and **Arquivos** can be hidden. — [AppRail.tsx L57-62](../../src/components/AppRail.tsx#L57)
  2. **Places**, which open full-page destinations: **Hoje / Meu Dia** (`Alt+H`, badge with the pending count, shown as "9+" above 9), **Agenda / Calendário** (`Alt+C`) and **Galáxia** (`Ctrl+Shift+G`). Each can be hidden. — [AppRail.tsx L235-268](../../src/components/AppRail.tsx#L235)
  3. **Bottom controls**, after a flexible spacer. **Trancar** appears only while protected pages are unlocked. **Nuvem** appears only when the Google Drive phase is not `off`. **Tema** (`Ctrl+Shift+D`) can be hidden. **Ajustes / Configurações** (`Ctrl+,`) is always shown. — [AppRail.tsx L274-317](../../src/components/AppRail.tsx#L274)
- A logo "p." sits at the top (`aria-hidden`). An animated "glider" moves between active buttons in groups 1 and 2, and an accent pip marks the current destination. Tooltips show the label and shortcut after a 380 ms hover delay. They are disabled when labels are on. — [AppRail.tsx L64-111, L200-202](../../src/components/AppRail.tsx#L64); [index.css L20160-20215](../../src/index.css#L20160)
- Short labels (when enabled) are "Páginas, Buscar, Galeria, Arquivos, Hoje, Agenda, Galáxia, Trancar, Nuvem, Tema, Ajustes". The tooltips and aria-labels use longer names: "Meu Dia", "Calendário", "Galáxia de notas", "Configurações". — [AppRail.tsx L58-61, L237-314](../../src/components/AppRail.tsx#L237)
- The cloud icon shows status: it pulses while syncing and gets an orange dot on `error` or `needs-auth`. — [index.css L20236-20251](../../src/index.css#L20236)

**Side panel (the `Sidebar` component)**
- Clicking a view button opens that view in the side panel. Clicking the view that is already open hides the panel. — [AppRail.tsx L18-23](../../src/components/AppRail.tsx#L18); [App.tsx `handleSelectSideView` L1898-1910](../../src/App.tsx#L1898)
- The open/closed state (`prefs.sidebarOpen`, default `true`) and the current view (`prefs.sideView`, default `'pages'`) are both persisted. — [storage.ts L72-74, L101](../../src/lib/storage.ts#L72)
- On desktop, closing the panel animates its width to 0 (`.sidebar--closed { width: 0; opacity: 0 }`), and `animatePanelToggle` runs on the stage. — [index.css L667-687](../../src/index.css#L667); [App.tsx L2635-2645](../../src/App.tsx#L2635)
- Width: `--sidebar-width` defaults to 268 px and is clamped to 220–380 px. The only control is a slider in Settings → Navegação ("Largura da barra lateral"). No drag handle exists in the code; a grep for resize and splitter logic found none for the panels. — [storage.ts L75, L559-562](../../src/lib/storage.ts#L559); [AppSettingsModal.tsx L1241-1265](../../src/components/AppSettingsModal.tsx#L1241); [usePrefs.ts L34](../../src/hooks/usePrefs.ts#L34)
- The non-Páginas views are `SearchView` (field "Buscar em todas as páginas" plus tag chips), `GalleryView` and `FilesView`. Gallery and Files each have a "Tela cheia" button that opens the full-page screen. Panel titles come from `SIDE_VIEW_TITLES`: Páginas / Buscar / Galeria / Arquivos. — [App.tsx L266-271, L3255-3290](../../src/App.tsx#L3255); [SidePanelViews.tsx L72-136, L587-662](../../src/components/SidePanelViews.tsx#L72)

**Main workspace (`<main class="workspace">`), top to bottom** — [App.tsx L3386-4133](../../src/App.tsx#L3386)
- **Focus-exit pill** ("Esc") in focus mode, and a **save-error / vault pill** when the disk vault or the mirror fails. — [App.tsx L3392-3408](../../src/App.tsx#L3392)
- **TopBar**. On the left (rail mode): back/forward history buttons (`Alt+←/→`), then breadcrumbs (current view, folder path or page path), then save, backup-reminder and read-only pills. On the right is a `topbar-quiet` group whose items stay at `opacity: 0` until the pointer is over the bar. That group holds: view mode (Escrever/Markdown/Ler/Dividir) or a page-type pill, PIN, Fixar, Revisão Ativa, Modo foco, a Pomodoro pill on study pages, and Histórico. An always-visible **⋯ page options** button (`Ctrl+Shift+P`) comes last. — [TopBar.tsx L313-660](../../src/components/TopBar.tsx#L313); [index.css L20329-20347](../../src/index.css#L20329)
- The TopBar also has a non-rail desktop branch with a sidebar toggle, Galáxia, theme, palette (`Ctrl+K`) and settings buttons. It renders only when `!railMode`. — [TopBar.tsx L315-325, L656-715](../../src/components/TopBar.tsx#L656)
- **WorkspaceTabsBar** (open pages as tabs). It shows only if `prefs.showTabsBar` is on, the screen is not mobile, focus mode is off, Meu Dia is closed, no folder is open, **and more than 1 tab is open**. Each tab has "Abrir ao lado" and close (`Alt+W`), and the bar has a "+" for a new note. The tab list keeps at most 12 ids. — [App.tsx L3477-3495](../../src/App.tsx#L3477); [WorkspaceTabsBar.tsx L77-165](../../src/components/WorkspaceTabsBar.tsx#L77); [App.tsx L1803-1805](../../src/App.tsx#L1803)
- **Banners**: read-only / sync, trashed page (Restaurar / Excluir permanentemente), archived page, and edit-locked page. — [App.tsx L3498-3600](../../src/App.tsx#L3498)
- **FormatToolbar** appears only on note pages and only if `prefs.showFormatToolbar` is on. It has been **off by default since layout revision 1** ("the calm note page: the fixed formatting toolbar is off (the selection toolbar and the "/" menu cover it)"). — [App.tsx L3602-3622](../../src/App.tsx#L3602); [storage.ts L55-59, L89](../../src/lib/storage.ts#L55)
- **NoteFindBar** (`Ctrl+F` / `Ctrl+H`) on note pages. — [App.tsx L3624-3642](../../src/App.tsx#L3624)
- **Stage** (`.workspace-stage-split`). It shows exactly one of these, in priority order: Galeria screen / Arquivos screen / Meu Dia (all three share the "Meu Dia slot") → FolderOverview → empty state ("Nova nota", `Alt+N`) → PIN lock view → one of 11 special page components → the note editor. The note editor has 4 view modes (blocks, markdown, read, split), the NoteOutline, and the FooterBar. — [App.tsx L3644-4002](../../src/App.tsx#L3644)
- **FooterBar** (note pages, not mobile, `prefs.showFooterBar` default on) has: word goal, font, text size −/+, find, outline, history, copy Markdown, export .md. — [App.tsx L3993-4007](../../src/App.tsx#L3993); [FooterBar.tsx L79-229](../../src/components/FooterBar.tsx#L79)
- Split view is forced back to blocks below 900 px. — [App.tsx L2659-2664](../../src/App.tsx#L2659)

**Secondary pane (right side)**
- There are two kinds: `StudyPdfSplitPane` (a PDF next to the note) and `SecondaryNotePane` (a second note, in read or edit mode, with "promote to primary" and close). The PDF pane wins if both are requested. Both are hidden in focus mode, in Meu Dia, Galeria and Arquivos, and when a folder is open. — [App.tsx L2646-2657, L4021-4103](../../src/App.tsx#L2646)
- Size: `.secondary-note-pane { width: 44%; min-width: 320px; max-width: 640px }`. At ≤960 px it stacks under the page at 46% height. At ≤767 px the split is a forced 50/50 vertical stack. No resize handle exists. — [index.css L12625-12635, L12695-12707, L19644-19657](../../src/index.css#L12625)
- Ways to open a second note: "Abrir ao lado" in the page menu, "Abrir ao lado" on a tab, the palette command "Abrir esta página no painel lado a lado", "Abrir ao lado" in the Galaxy, and book reading notes. The PDF pane opens from the palette command "Estudar PDF lado a lado com fichamento…". — [App.tsx L3044-3046, L1507-1510](../../src/App.tsx#L3044); [WorkspaceTabsBar.tsx L139](../../src/components/WorkspaceTabsBar.tsx#L139); [CommandPalette.tsx L535-536, L583-584](../../src/components/CommandPalette.tsx#L583); [KnowledgeGraphModal.tsx L1092](../../src/components/KnowledgeGraphModal.tsx#L1092)

**Galaxy, focus mode and typing**
- With the rail, the Galaxy fills the stage card instead of floating as a modal. Any other rail action closes it first (`leaveGalaxy`). While it is open, `panelOpen` is passed to the rail as false. — [index.css L20301-20323](../../src/index.css#L20301); [App.tsx L3207-3222](../../src/App.tsx#L3207)
- Focus mode (`Ctrl+Shift+F`) hides the rail, the side panel, the tab bar, the secondary panes and everything with the `.chrome-fade` class (`.workspace--focus .chrome-fade { opacity:0; visibility:hidden }`). This includes the TopBar. — [App.tsx L2635, L3206](../../src/App.tsx#L3206); [index.css L1100-1104](../../src/index.css#L1100)
- While the user types, the chrome is dimmed (`workspace--typing`) when `dimChromeWhenTyping` is on, which is the default. — [App.tsx L2938-2944](../../src/App.tsx#L2938); [storage.ts L84](../../src/lib/storage.ts#L84)
- Status indicators: Meu Dia badge on the rail, cloud status on the rail, save-state and backup-reminder pills (after 7 days without a backup), "Falha no cofre em disco" pill, read-only banner, and toasts. — [App.tsx L262, L3404-3421](../../src/App.tsx#L3404)

**History**
- In PR #8 (commit `cf59a54`) the rail became an activity bar because "the left rail and the sidebar duplicated each other (two search fields, two ways to open pages)". Search moved into the Buscar view only, and the duplicate search field, the old panel toggle and the "Nova nota" buttons were removed from the rail. — [commit cf59a54](../../.git) (`git show cf59a54`); [GitHub PR #8](https://github.com/PerfeitoChaves/pore-notes/pull/8)
- The dark icon rail itself arrived earlier in `d06a9b6` ("Dark icon rail beside the sidebar; galaxy view fitted into the app. Calmer blank note page"). — `git log -1 d06a9b6`

### Inferences
- The TopBar's non-rail desktop buttons (sidebar toggle, Galáxia, theme, palette, settings) only render when the screen is not mobile and `showRail` is false. In `App.tsx` that happens only in focus mode, and focus mode hides the TopBar through `.chrome-fade`. So on desktop these buttons look like unreachable code left over from before the rail.
- Because the quiet TopBar tools are invisible until hover, a note page at rest shows little chrome: breadcrumbs, back/forward and ⋯ in the top bar, plus the footer bar.

### Gaps
- Pixel sizes of the stage and top bar at common window sizes were not checked visually, because the app was not run.
- The Windows WebView2 host chrome (title bar, tray) was not inspected. The Settings shortcut list only mentions `Ctrl+Alt+N` "Captura rápida global (app desktop na bandeja)".

---

## Q2. What does the sidebar contain, and how deep can the hierarchy go?

### Takeaway
On desktop the Páginas view holds a header (+ new page, multi-select), then three tree sections — **Fixadas**, **Pastas** and **Páginas** — and a footer with **Arquivo** and **Lixeira**. Meu Dia, Calendário, "Nova nota", search, tags and settings are rendered in the component but hidden or omitted in rail mode, because the rail owns them. The hierarchy is Folder → subfolders (any depth) → Category (one level) → Page → subpages (any depth). Visual indentation stops growing after 3 levels.

### Cited Findings
- Header: the "pore." wordmark (hidden by CSS in rail mode) and the panel title ("Páginas" or the view title). In rail mode only, a **"+" Nova página** button (`Alt+N`). Also a **multi-select** button and a close button for mobile. — [Sidebar.tsx L1586-1628](../../src/components/Sidebar.tsx#L1586)
- The search input ("Buscar notas...") and the `#tag` filter drawer render **only when not in rail mode**, which means only on mobile. — [Sidebar.tsx L1631-1694](../../src/components/Sidebar.tsx#L1631)
- The "Atalhos" nav (**Nova nota** `Alt+N`, **Meu Dia** with badge, **Calendário**) is rendered in the Páginas view, but CSS hides it in rail mode. The same CSS hides the wordmark and the footer's lock, cloud and settings buttons: "The rail owns these, so the notes panel drops its duplicates." — [Sidebar.tsx L1696-1735](../../src/components/Sidebar.tsx#L1696); [index.css L20263-20272](../../src/index.css#L20263)
- The list shows either a flat result list (when a search or tag filter is active) or three sections. — [Sidebar.tsx L1864-2003](../../src/components/Sidebar.tsx#L1864)
  - **Fixadas**: pinned pages, flat, shown only if at least one exists.
  - **Pastas**: root folders and root categories. Its "+" offers "Nova pasta / projeto" and "Nova categoria", and right-clicking the header offers the same.
  - **Páginas**: collapsible list of pages outside folders. Its "+" opens a popover with **all 12 page types and "A partir de template…"**. Right-clicking the header lists the 12 types again, plus show/hide. — [Sidebar.tsx L1468-1550, L1938-2000](../../src/components/Sidebar.tsx#L1468)
- Footer: **Arquivo** (collapsible list of archived folders and pages, with a count) and **Lixeira** (collapsible list, count, "guarda por 30 dias"). Opening one closes the other. Lock, cloud and settings icons follow, hidden in rail mode. — [Sidebar.tsx L2004-2342](../../src/components/Sidebar.tsx#L2004)
- Row actions: folder rows have "+ Adicionar em {pasta}" and "Opções da pasta". Category rows have "+ Nova página em {categoria}" and "Opções". Page rows have an expand toggle for subpages and "Opções da página". Each row also has a right-click menu with "Nova página…" and "Nova categoria". Multi-select mode offers move, pin, export, archive and delete. — [Sidebar.tsx L1023-1090, L1175-1241, L1345-1423, L1759-1811, L2367-2412](../../src/components/Sidebar.tsx#L1345)
- Data model: `WorkspaceFolder { parentId }` (folders nest), `WorkspaceCategory { folderId }` (a category belongs to one folder or to the root and cannot nest), `Note { parentId, folderId?, categoryId? }`. — [types/note.ts L51-67, L86-88](../../src/types/note.ts#L51)
- `createWorkspaceFolder` accepts any existing parent and has no depth check. Rendering recurses through subfolders, categories, pages and subpages (`renderFolder(sub, depth+1)`, `renderCategory(cat, depth+1)`, `renderNoteRow(child, depth+1)`), using `visited`/`seen` sets to stop cycles. — [useNotes.ts L1719-1733](../../src/hooks/useNotes.ts#L1719); [Sidebar.tsx L1127, L1274, L1444-1450](../../src/components/Sidebar.tsx#L1444)
- Indentation is capped: `padLeft = 6 + Math.min(depth, 3) * 10` (and similar formulas). Levels below 3 all get the same indent. — [Sidebar.tsx L822, L981-982, L1145, L1310](../../src/components/Sidebar.tsx#L1145)
- Opening a folder shows a **FolderOverview** in the stage. From there the user can create pages, subfolders and categories. — [App.tsx L3678-3700](../../src/App.tsx#L3678)
- First launch (nothing saved yet) creates a sample workspace. It has a pinned page "Bem-vindo ao pore." with the subpage "Guia de sintaxe e mídia". It also has the folder "Casa" with categories "Rotina & Trabalho" (Agenda da Casa, Kanban de Trabalho) and "Listas & Notas" (Checklist da Casa, Anotações da Casa), and a page "Notas rápidas". — [storage.ts L314-322](../../src/lib/storage.ts#L314); [seedNotes.ts L26-200](../../src/data/seedNotes.ts#L26)

### Inferences
- A page can sit at least 5 structural levels deep (folder › subfolder › category › page › subpage), and both subfolders and subpages can repeat without limit. Past depth 3 the tree no longer shows the depth through indentation.
- The seed data already shows a 3-level structure (Folder › Category › Page) the first time the app opens.

### Gaps
- Breadcrumb truncation for deep paths was not inspected in detail (the TopBar breadcrumbs are at [TopBar.tsx L353-450](../../src/components/TopBar.tsx#L353)).

---

## Q3. How does mobile differ (bottom nav, drawer, edge swipe, Android back, first launch)?

### Takeaway
At ≤767 px the rail disappears. Its place is taken by a **5-item bottom bar** (Páginas, Meu Dia, Criar, Estudos, Buscar), a **mobile top bar**, and an **off-canvas drawer**. The drawer is the full non-rail sidebar, with its own search, tags, Nova nota, Meu Dia, Calendário and settings. It opens from the hamburger, the bottom-bar "Páginas", or a left-edge swipe. Android back closes overlays, the drawer and the side panes, in order. It does not step back through page history, Meu Dia or folder screens.

### Cited Findings
- The bottom bar renders when `isMobileScreen && !focusMode`. — [App.tsx L4105-4131](../../src/App.tsx#L4105)
- The bottom bar is a 5-column grid with a minimum height of 62 px plus the safe area. Its items: — [MobileBottomNav.tsx L62-125](../../src/components/MobileBottomNav.tsx#L62); [index.css L19003-19016](../../src/index.css#L19003)
  - **Páginas**: toggles the drawer.
  - **Meu Dia**: badge with the count, shown as "99+" above 99.
  - **Criar**: center pill. Opens the "Nova página" modal with the tabs "Tipos de página" and "Templates", targeting the current folder. Hidden in read-only mode.
  - **Estudos**: opens a Flashcards deck, preferring one in the current folder, or creates one.
  - **Buscar**: opens the **command palette**, not a search view (aria-label "Buscar páginas e comandos").
- The bottom bar hides while the on-screen keyboard is open (the `visualViewport` height drops by more than 140 px). — [MobileBottomNav.tsx L35-60](../../src/components/MobileBottomNav.tsx#L35)
- Mobile top bar: — [TopBar.tsx L191-310](../../src/components/TopBar.tsx#L191)
  - Left: a **hamburger** (opens or closes the drawer) and a **title**. Tapping the title goes to the parent folder, or opens the drawer when nothing is open.
  - Right: on note pages a **Ler/Editar** pill and Revisão Ativa, plus a Pomodoro on study pages. Then **⋯ page options** when a page is open; otherwise **theme** and **settings** buttons.
- The drawer is `position: fixed; z-index: 35`, closed with `translateX(-100%)`, with a dimmed `.sidebar-backdrop` behind it (z 30) that closes the drawer on tap. Its width is still `--sidebar-width`. — [index.css L4900-4926](../../src/index.css#L4900); [Sidebar.tsx L1575-1579](../../src/components/Sidebar.tsx#L1575)
- In mobile (non-rail) mode the drawer shows the wordmark, the close button, multi-select, the search field and tag filter, the nav (Nova nota / Meu Dia / Calendário), Fixadas / Pastas / Páginas, and the footer (Arquivo, Lixeira, lock, cloud, **Configurações**). The panel views (Buscar, Galeria, Arquivos) are rail-only. On mobile, `pagesView` is always true. — [Sidebar.tsx L243, L1631-1735](../../src/components/Sidebar.tsx#L243)
- PR #8 says: "On mobile there is no rail, so the sidebar keeps its own search." — [GitHub PR #8](https://github.com/PerfeitoChaves/pore-notes/pull/8)
- **Edge swipe** (`useEdgeSwipe`, enabled when mobile and not in focus mode): — [useEdgeSwipe.ts L11-18, L29-46, L68-73, L199-225](../../src/hooks/useEdgeSwipe.ts#L68); [App.tsx L556-561](../../src/App.tsx#L556)
  - It works only below 768 px. A touch must start within **24 px** of the left edge to open the drawer.
  - The gesture commits to an axis after 8 px and must be more horizontal than vertical (`|dx| > 1.2·|dy|`).
  - The drawer follows the finger and rubber-bands up to 56 px past fully open.
  - On release, it lands open or closed based on position plus 0.2 s of momentum, with a spring that starts at the finger's speed.
  - An open drawer can be dragged closed, from the drawer or the backdrop.
  - The swipe is ignored on inputs, contenteditable, selects, dialogs, context menus, the lightbox, `canvas`, `[data-no-drawer-swipe]` and horizontal scrollers.
- **Android back** works in two steps. — [MainActivity.java L37-63](../../android/app/src/main/java/app/pore/notes/MainActivity.java#L37); [App.tsx L2427-2500](../../src/App.tsx#L2427)
  1. `MainActivity` sends a cancelable `pore:android-back` event to the page. If JS cancels it, back is consumed. Otherwise the WebView goes back if it can, else the system back runs.
  2. The JS handler closes the first open item in this order: lightbox or context menu (by sending Escape) → writing reviewer → image studio → workspace search → galaxy → app settings → page quick menu → page settings → sync modal → history → find bar → backup modal → palette → page-create modal → PIN modal → emoji picker → GIF picker → media modal → **drawer (mobile only)** → study PDF pane → secondary pane → focus mode.
- The handler does not cover Meu Dia, the Galeria/Arquivos screens, FolderOverview or in-app page history (`navHistory`, used by `Alt+←/→`). The app has no URL routing: a grep for `pushState|replaceState|popstate|react-router` in `src` found nothing. — [App.tsx L2427-2500](../../src/App.tsx#L2427)
- **First launch on a phone**: — [App.tsx L537-554](../../src/App.tsx#L537); [storage.ts L93](../../src/lib/storage.ts#L93); [useNotes.ts L96-106](../../src/hooks/useNotes.ts#L96)
  - A startup effect closes the drawer when `innerWidth <= 767` and there are notes. The sample workspace always has notes.
  - `startupView` defaults to `'last'`, so the last active note opens, or else the first note in `sortNotes` order. The other options are `'myday'` and `'new'`.
- Other mobile differences: — [App.tsx L2318, L3477-3483, L3993](../../src/App.tsx#L2318); [index.css L19663-19680](../../src/index.css#L19663)
  - The tab bar and the footer bar are hidden on mobile.
  - `Ctrl+Shift+B` (side search) is disabled on mobile.
  - The block gutter (drag handle) is hidden on phones; long-press → "Selecionar" is used instead.
  - Split view is unavailable below 900 px.
  - The Galaxy becomes full-screen (`100vw × 100dvh`). — [index.css L19980-20010](../../src/index.css#L19980)
- **Android entry points outside the UI** (launcher shortcuts, share target, notifications): shortcuts `my_day`, `calendar`, `voice_note` and default (new note); reminder notifications open a calendar item or a study review; shared text creates a note. — [App.tsx L1556-1600](../../src/App.tsx#L1556)

### Inferences
- The drawer can be opened 3 ways (hamburger, bottom-bar "Páginas", edge swipe) and closed in 5 (the same three, the close button, a backdrop tap) plus Android back.
- Because no URL history is pushed, `webView.canGoBack()` is probably false in normal use. Pressing back with no overlay open would then fall through to the system back (exit or background) even after moving between several pages. This is inferred from code and was not tested on a device.
- With the drawer closed and the "last note" startup, a first-time phone user probably lands directly on a page (likely the pinned "Bem-vindo ao pore.") with the bottom bar visible. The exact `sortNotes` order was not checked.

### Gaps
- Whether a long-press in the Android WebView fires the app's `contextmenu` fallback menu was not verified ([ContextMenu.tsx L369](../../src/components/ContextMenu.tsx#L369)).
- The tablet range (768–900 px: rail shown, no split view; 768–960 px: secondary pane stacked) was not checked visually.

---

## Q4. What are the main screens and page types, and how is each reached? How many entry points do key actions have?

### Takeaway
There are **12 page types**, which render in the stage. Several **non-page screens** share the same stage: Meu Dia, Galeria, Arquivos, FolderOverview and Galáxia. Many modals sit on top: palette, settings, workspace search, history, sync, backup, page-type picker, writing reviewer. Key actions have many entry points. On desktop, new note has about 13 surfaces, search about 6 separate surfaces, settings 4, Meu Dia 4 plus a startup option, and calendar 5–6.

### Cited Findings
**Page types (`PAGE_TYPE_LIST`)** — [pageTypes.ts L34-114](../../src/lib/pageTypes.ts#L34)
- Nota, Base de Dados, Flashcards & Revisão, Livro (EPUB), Calendário, Agenda, Quadro Kanban, Matriz de Foco, Checklist, Treinos & Rotina, Feed (Discord), Quadro Infinito (Miro).
- Each special type has its own component in `src/components/pages/`. Note pages use the BlockEditor, EditorPane or MarkdownPreview depending on the view mode, or ActiveRecallNoteView. — [App.tsx L3731-3990](../../src/App.tsx#L3731)
- Every type is reached the same way as any page: through the sidebar tree, tabs, the palette's Notas section, links/backlinks, or the Galaxy. Some types also have dedicated shortcuts, listed below.

**Non-page screens that share the stage**
- **Meu Dia**: a "VISÃO DIÁRIA" header with chips **Buscar** (opens the palette), **Calendário** and **Nova nota**. Below it are 7 hideable cards: overdue, reading, study, agenda, routine, matrix and highlights (checklists & kanban). — [MyDayView.tsx L515-540, L584-902](../../src/components/MyDayView.tsx#L584); [AppSettingsModal.tsx L144-150](../../src/components/AppSettingsModal.tsx#L144)
- **Galeria / Arquivos full screens** "ride on the Meu Dia slot of the stage (myDayOpen stays true while one shows)". — [App.tsx L382-391, L966-976](../../src/App.tsx#L382)
  - Galeria: masonry grid, month groups, page filter, sort, P/M/G thumbnails, lightbox.
  - Arquivos: type cards (books, PDFs, audio, video, other), a table, previews, download. — [MediaLibraryScreens.tsx L176-240, L340-420](../../src/components/MediaLibraryScreens.tsx#L176)
  - Ways in: the "Tela cheia" button in the side views, the palette ("Abrir Galeria", "Abrir Arquivos"), and the right-click fallback menu. — [App.tsx L3176-3177, L3278, L3286](../../src/App.tsx#L3176); [CommandPalette.tsx L412-428](../../src/components/CommandPalette.tsx#L412)
- **Calendar**: the rail, `Alt+C`, the drawer nav and the Meu Dia chip all call `handleOpenCalendar`. It opens the first non-archived, non-trashed Calendário page, or **creates one** if none exists. The calendar is therefore a page type that also has "place" buttons. — [App.tsx L1383-1389](../../src/App.tsx#L1383)
- **Study**: the mobile bottom-bar "Estudos", the palette's "Estudar Flashcards" and the Meu Dia study card call `handleOpenOrCreateStudyDeck`. It prefers a deck in the current folder, then any deck, else it creates one. There is no rail item for study. — [App.tsx L1392-1420](../../src/App.tsx#L1392); [MyDayView.tsx L702-707](../../src/components/MyDayView.tsx#L702)
- **Galáxia** (graph): the rail (`Ctrl+Shift+G`) and the palette. It fills the stage on desktop and is full-screen on mobile. — [AppRail.tsx L258-268](../../src/components/AppRail.tsx#L258); [CommandPalette.tsx L570-571](../../src/components/CommandPalette.tsx#L570)
- **Right-click fallback menu** (anywhere without its own menu): Nova nota; Nova página ▸ (12 types); Buscar e comandos; Meu Dia; Galeria; Arquivos; "Esta página ▸"; show/hide sidebar; Modo foco; theme; Configurações. — [App.tsx L3155-3190](../../src/App.tsx#L3155)

**Entry-point counts (code paths visible to the user)**

| Action | Desktop surfaces | Mobile surfaces |
|---|---|---|
| **New note / page** | 1) `Alt+N`; 2) "+" in the side panel header; 3) "+" on the Páginas section (12 types + template); 4) right-click on the Páginas section header; 5) "+" on folder and category rows; 6) row menu "Nova página…"; 7) tab bar "+" (only with ≥2 tabs); 8) empty-state "Nova nota"; 9) Meu Dia chip "Nova nota"; 10) right-click fallback (Nova nota, Nova página ▸); 11) palette ("Nova nota", 11 "Nova página: X", templates); 12) FolderOverview create; 13) `Ctrl+Alt+N` global capture (desktop tray). Subpages add the page menu "Criar subpágina" and the palette "Criar subpágina nesta nota". | 1) bottom-bar **Criar**; 2) drawer "Nova nota"; 3) drawer "+" on Páginas; 4) palette (via Buscar); 5) Meu Dia chip; 6) empty state; 7) Android launcher shortcuts and share target |
| **Search** | 1) rail **Buscar** side view (`Ctrl+Shift+B`); 2) **Ctrl+K palette** (notes, commands, folders, events, templates); 3) **Ctrl+Alt+F** workspace search & replace modal; 4) **Ctrl+F** find in note (also footer button and palette); 5) Meu Dia "Buscar" chip → palette; 6) right-click "Buscar e comandos" → palette. Scoped filters also exist in the Galeria/Arquivos screens, the Files side view and the Galaxy. | 1) bottom-bar **Buscar** → palette; 2) drawer search field + `#tag` filter; 3) Meu Dia chip → palette |
| **App settings** | 1) rail **Ajustes**; 2) `Ctrl+,`; 3) palette; 4) right-click fallback. The sidebar-footer gear and the TopBar gear exist but are hidden in rail mode. | 1) drawer footer gear; 2) top-bar gear (only when no page is open); 3) palette |
| **Open Meu Dia** | 1) rail **Hoje**; 2) `Alt+H`; 3) palette "Abrir Meu Dia"; 4) right-click fallback; plus a startup setting. The sidebar nav item is hidden in rail mode. | 1) bottom-bar **Meu Dia**; 2) drawer "Meu Dia"; 3) palette; 4) Android launcher shortcut |
| **Open calendar** | 1) rail **Agenda**; 2) `Alt+C`; 3) Meu Dia chip; 4) the calendar page in the tree or tabs; 5) palette (the page under Notas, or "Nova página: Calendário"); 6) reminder notifications | 1) drawer "Calendário"; 2) Meu Dia chip; 3) tree; 4) palette; 5) Android shortcut; 6) reminder notifications |

Sources for the table: [App.tsx L2173-2200, L3155-3190, L3711-3722, L4105-4131](../../src/App.tsx#L2173); [Sidebar.tsx L1592-1603, L1696-1735, L1468-1550, L2337](../../src/components/Sidebar.tsx#L1592); [MyDayView.tsx L523-540](../../src/components/MyDayView.tsx#L523); [CommandPalette.tsx L352-360, L405-457](../../src/components/CommandPalette.tsx#L352); [WorkspaceTabsBar.tsx L160-165](../../src/components/WorkspaceTabsBar.tsx#L160); [TopBar.tsx L286-305](../../src/components/TopBar.tsx#L286); [AppSettingsModal.tsx L259](../../src/components/AppSettingsModal.tsx#L259). A grep of `CommandPalette.tsx` found no command named "Abrir calendário".

### Inferences
- The calendar is both a "place" (rail and nav buttons) and a page in the tree. The rail button may silently **create** a Calendário page the first time.
- The label "Agenda" on the rail opens the **Calendário** page type, while a separate page type is also called **Agenda**. Labels also differ by surface: "Hoje" vs "Meu Dia", "Ajustes" vs "Configurações", and "Buscar" means the side search view on desktop but the command palette on mobile.

### Gaps
- The internal navigation of each page type was not reviewed: the calendar's Dia/4 dias/Semana/Mês/Agenda views (listed in the README), the book reader's panels, and database views.
- Some palette commands depend on context, so the exact number of palette entries at any moment was not counted.

---

## Q5. What do the command palette and keyboard shortcuts offer, and which settings change the layout?

### Takeaway
`Ctrl+K` opens a palette with 7 sections. It holds dozens of actions: navigation, page creation, insert, typography, security, import/export. The global key handler defines about 30 shortcuts, and the Settings "Atalhos" list documents 21 of them. Settings has 8 tabs plus a search field. Layout-related options cover rail labels and hidden items, the badge, the tab bar, the footer and format toolbars, dimming while typing, sidebar width, startup view, density, contrast, transparency, motion level and the Meu Dia cards.

### Cited Findings
- **Palette sections**: `'Ações' | 'Templates' | 'Pastas' | 'Inserir' | 'Tipografia' | 'Eventos' | 'Notas'`. There are also "Continuar leitura: {book}" entries. — [CommandPalette.tsx L177, L1281](../../src/components/CommandPalette.tsx#L177)
- The Ações section includes: — [CommandPalette.tsx L352-890](../../src/components/CommandPalette.tsx#L352)
  - Creation and navigation: view modes, Abrir Meu Dia, Abrir Galeria, Abrir Arquivos, Nova nota, Nova pasta, Nova categoria, Criar subpágina, 11 "Nova página: X", Galáxia, open side by side, Configurações globais, and a sidebar toggle (`Ctrl+\`).
  - Display and study: theme, focus, typing animation, Estudar Flashcards, Revisão Ativa, Estudar PDF lado a lado.
  - Data and maintenance: import, export backup, sync, PWA install, workspace search & replace, grammar review, page settings, five PIN/lock actions, find and replace, outline, undo, redo, history, duplicate, export .md, print to PDF, archive or restore, trash, empty trash.
- **The Inserir section** has 15+ block types (prompt, table, code, post-it, callout, emoji, GIF, image, Mermaid, LaTeX, voice, audio, video…). **The Tipografia section** covers fonts, theme palettes, sheet styles, text colours, highlights and underlines. — [CommandPalette.tsx L897-1141](../../src/components/CommandPalette.tsx#L897)
- **Global shortcuts handled in `App.tsx`**: — [App.tsx L2168-2370, L1457-1466](../../src/App.tsx#L2168)
  - Navigation and panels: `Ctrl+K` palette, `Ctrl+,` settings, `Alt+N` new note, `Alt+C` calendar, `Alt+H` Meu Dia (also closes Galeria/Arquivos), `Ctrl+\` side panel, `Ctrl+Shift+B` search view (desktop only), `Ctrl+Shift+G` galaxy, `Alt+←/→` history, `Ctrl+Shift+T` reopen tab, `Alt+W` close tab.
  - Editing and view: `Ctrl+E` write/read, `Ctrl+Shift+F` focus, `Ctrl+Shift+D` theme, `Ctrl+F` / `Ctrl+H` find and replace, `Ctrl+Shift+O` outline, `Ctrl+Z` / `Ctrl+Y` / `Ctrl+Shift+Z` / `Ctrl+Shift+C` undo and redo, `Ctrl+Shift+K` insert link, `Ctrl+Shift+R` active recall.
  - Tools: `Ctrl+Alt+F` workspace search, `Ctrl+Shift+H` history, `Ctrl+Shift+P` page settings, `Ctrl+Shift+S` sync, `Ctrl+Shift+L` writing reviewer, `Esc` (closes the top overlay, then exits focus).
- The **Settings → Atalhos** list (`SHORTCUTS_LIST`) has 21 entries. It does **not** list `Alt+C`, `Ctrl+Shift+S`, `Ctrl+Shift+L`, `Ctrl+Shift+R` or `Ctrl+Shift+K`. — [AppSettingsModal.tsx L237-261](../../src/components/AppSettingsModal.tsx#L237)
- **Settings tabs** (8): Aparência, Navegação, Escrita, Movimento, Meu Dia, Privacidade, Dados & nuvem, Atalhos. A "Buscar configuração…" field filters them. — [AppSettingsModal.tsx L110-119, L478](../../src/components/AppSettingsModal.tsx#L110)
- **Settings that change the layout:**
  - **Navegação**: "Nomes sob os ícones" (`railLabels`, default off); "Itens da barra de ícones" (`railHidden`, which can hide Galeria, Arquivos, Meu Dia, Calendário, Galáxia and Tema; Páginas, Buscar and Ajustes cannot be hidden); "Contador do Meu Dia" (`railBadge`, default on); "Barra de abas abertas" (`showTabsBar`, default on); "Ao iniciar o pore." (Última nota / Meu Dia / Nova nota); "Largura da barra lateral" (220–380 px). — [AppSettingsModal.tsx L134-141, L1141-1265](../../src/components/AppSettingsModal.tsx#L1141); [storage.ts L94-101](../../src/lib/storage.ts#L94)
  - **Meu Dia**: "Cartões do Meu Dia" (7 toggles) and "Abrir o Meu Dia ao iniciar". The second is the same `startupView === 'myday'` setting found under Navegação. — [AppSettingsModal.tsx L1272-1305](../../src/components/AppSettingsModal.tsx#L1272)
  - **Aparência**: theme (Claro/Escuro/Sistema); **density** `uiDensity` (Compacta / Padrão / Ampla → `data-density`); **contrast** (Normal / Alto → `data-contrast`); reduce transparency (solid surfaces); accent colour (preset or custom); surface tone; UI font. — [AppSettingsModal.tsx L530-532, L705-748](../../src/components/AppSettingsModal.tsx#L705); [usePrefs.ts L17-33](../../src/hooks/usePrefs.ts#L17)
  - **Escrita**: default view mode, line height, default page width (Padrão / Larga / Cheia), fixed formatting toolbar (default **off**), footer bar (default on), "dim chrome while typing" (default on). — [AppSettingsModal.tsx L769-852, L990-1034](../../src/components/AppSettingsModal.tsx#L990)
  - **Movimento**: `motionLevel` (Fluida / Calma / Rápida / Nenhuma → `data-motion`) and typing animation on/off with its style (Rastro + Pulso / Só deslize). Springs turn off when the OS asks for reduced motion (`data-springs`). — [AppSettingsModal.tsx L1052-1127](../../src/components/AppSettingsModal.tsx#L1052); [usePrefs.ts L24-27, L51-58](../../src/hooks/usePrefs.ts#L24)
- Per-page layout settings (page width, page theme, sheet style) live in the page settings popover (`data-page-width`, `data-page-theme` and `data-page-sheet` on `<main>`). — [App.tsx L3386-3391](../../src/App.tsx#L3386)

### Inferences
- The palette is the most complete navigation surface and the only one present on both platforms with the same content. On mobile it is also the only route to Galeria, Arquivos and Galáxia (no bottom-bar or drawer item), apart from the fallback context menu, whose behaviour on touch was not checked.
- The rail can be reduced to 3 fixed buttons (Páginas, Buscar, Ajustes) plus the conditional Trancar and Nuvem.

### Gaps
- The exact CSS effect of each density level (spacing values) was not measured.
- Not every shortcut defined inside individual page components (calendar, book, canvas) was listed.

---

## Q6. About how many top-level navigation destinations are visible at once on desktop and on mobile?

### Takeaway
**Desktop (default settings, a note open, Páginas panel open)**:
- The rail shows **9 buttons**, rising to **11** when Trancar and Nuvem appear.
- The side panel adds 2 header actions, three tree sections and 2 footer destinations (Arquivo, Lixeira).
- The top bar adds back, forward, breadcrumbs and ⋯ at rest, and 6–9 more tools on hover. The tab bar appears once 2+ pages are open. The footer bar adds about 8 note tools.

**Mobile (drawer closed)**:
- The bottom bar shows **5 items**, or 4 in read-only mode.
- The top bar shows hamburger, title, Ler/Editar, Revisão Ativa and ⋯ (or theme and settings).
- Opening the drawer adds 3 nav items, 3 tree sections, 2 footer destinations and up to 3 icons.

### Cited Findings
- Rail by default: Páginas, Buscar, Galeria, Arquivos | Hoje, Agenda, Galáxia | Tema, Ajustes = **9** (`railHidden: []` by default). Trancar and Nuvem are conditional. — [AppRail.tsx L57-62, L235-317](../../src/components/AppRail.tsx#L57); [storage.ts L95-97](../../src/lib/storage.ts#L95)
- Side panel (rail mode, Páginas view): "+", multi-select; Fixadas (if any), Pastas (+), Páginas (+, collapsible); footer Arquivo and Lixeira. — [Sidebar.tsx L1586-1628, L1890-2003, L2280-2300](../../src/components/Sidebar.tsx#L1890)
- Desktop top bar at rest: back, forward, breadcrumbs, save/backup pills, ⋯. On hover: view-mode control (4 segments) or type pill, PIN, Fixar, Revisão Ativa, Foco, Pomodoro (study), Histórico. — [TopBar.tsx L313-660](../../src/components/TopBar.tsx#L313); [index.css L20329-20347](../../src/index.css#L20329)
- Footer bar (note pages): word goal, font, size −/+, find, outline, history, copy MD, export MD. — [FooterBar.tsx L79-229](../../src/components/FooterBar.tsx#L79)
- Tab bar appears only with more than 1 open tab. — [App.tsx L3477-3483](../../src/App.tsx#L3477)
- Mobile bottom bar has 5 grid columns; "Criar" is hidden in read-only mode. — [MobileBottomNav.tsx L62-125](../../src/components/MobileBottomNav.tsx#L62); [index.css L19003-19006](../../src/index.css#L19003)
- Mobile drawer content: nav (Nova nota, Meu Dia, Calendário), Fixadas / Pastas / Páginas, footer Arquivo, Lixeira, lock*, cloud*, Configurações (*conditional). — [Sidebar.tsx L1696-1735, L2280-2342](../../src/components/Sidebar.tsx#L1696)

### Inferences
- **Desktop counts.** Distinct places a user can go (not tools) are: rail 7 (Páginas, Buscar, Galeria, Arquivos, Meu Dia, Calendário, Galáxia) + Ajustes + Arquivo + Lixeira = **about 10 top-level destinations**, before counting the tree. Counting every interactive navigation and tool control in the rail, panel header and footer, top bar at rest and footer bar gives about 25.
- **Mobile counts.** About **5** primary destinations (bottom bar) plus 2 in the top bar. With the drawer open, about 11 more.

### Gaps
- These are static counts from the code. Real visibility (scroll position, collapsed sections, hover state) was not observed in a running app.

---

## Q7 (cross-cutting). Where is the same action reachable from several places, where is navigation duplicated, where do many destinations compete, and where is the structure deep or dense?

### Takeaway
Duplication was reduced on desktop in PR #8, where rail and panel duplicates were hidden. It remains in several places: multiple search surfaces, a drawer opener that appears twice on mobile, theme, lock and history controls in 3–5 places each, Galeria and Arquivos existing both as panel views and as full screens, the calendar being both a "place" and a page, and one setting that appears in two Settings tabs. The tree can nest without limit, and the palette is very dense.

### Cited Findings
**Several entry points for one action**
- Search has three different desktop UIs (side Buscar view, `Ctrl+K` palette, `Ctrl+Alt+F` workspace modal) plus in-note find. On mobile, "Buscar" opens the palette while the drawer has its own search field. The same word leads to different surfaces depending on the platform. — [AppRail.tsx L59](../../src/components/AppRail.tsx#L59); [App.tsx L2173-2177, L2240-2244](../../src/App.tsx#L2173); [MobileBottomNav.tsx L115-123](../../src/components/MobileBottomNav.tsx#L115); [Sidebar.tsx L1631-1660](../../src/components/Sidebar.tsx#L1631)
- New note / page: about 13 desktop surfaces and about 7 mobile surfaces (see the Q4 table).
- Theme toggle: rail Tema, `Ctrl+Shift+D`, palette, right-click fallback, Settings → Aparência; on mobile, the top bar. — [AppRail.tsx L298-313](../../src/components/AppRail.tsx#L298); [App.tsx L3186](../../src/App.tsx#L3186); [TopBar.tsx L281-293](../../src/components/TopBar.tsx#L281)
- Lock all protected pages: rail Trancar, TopBar PIN menu "Trancar tudo", palette "Bloquear todas", and the sidebar footer lock on mobile. — [AppRail.tsx L275-287](../../src/components/AppRail.tsx#L275); [TopBar.tsx L560-575](../../src/components/TopBar.tsx#L560); [CommandPalette.tsx L756-757](../../src/components/CommandPalette.tsx#L756)
- Version history: TopBar Histórico (quiet group), FooterBar history button, `Ctrl+Shift+H`, palette "Abrir Log e História". Find in note: footer button, `Ctrl+F`, palette. — [TopBar.tsx L629-638](../../src/components/TopBar.tsx#L629); [FooterBar.tsx L183-208](../../src/components/FooterBar.tsx#L183)
- Page options: TopBar ⋯, `Ctrl+Shift+P`, the row "Opções da página" in the sidebar, right-click "Esta página ▸", and the palette "Configurações da página". — [TopBar.tsx L642-654](../../src/components/TopBar.tsx#L642); [Sidebar.tsx L1090](../../src/components/Sidebar.tsx#L1090); [App.tsx L3179](../../src/App.tsx#L3179); [CommandPalette.tsx L705-706](../../src/components/CommandPalette.tsx#L705)
- The startup view appears twice in Settings: Navegação "Ao iniciar o pore." and Meu Dia "Abrir o Meu Dia ao iniciar". — [AppSettingsModal.tsx L1222-1233, L1292-1301](../../src/components/AppSettingsModal.tsx#L1222)

**Duplicated navigation structures**
- Mobile drawer opener: the top-bar hamburger and the bottom-bar "Páginas" do the same thing, and the edge swipe is a third way. Meu Dia appears in both the bottom bar and the drawer nav. — [TopBar.tsx L195-201](../../src/components/TopBar.tsx#L195); [MobileBottomNav.tsx L64-89](../../src/components/MobileBottomNav.tsx#L64); [Sidebar.tsx L1710-1722](../../src/components/Sidebar.tsx#L1710)
- On desktop, duplicates are still in the DOM but hidden with CSS: the sidebar nav (Nova nota / Meu Dia / Calendário), the footer lock, cloud and settings, and the non-rail TopBar buttons. — [index.css L20263-20272](../../src/index.css#L20263); [TopBar.tsx L656-715](../../src/components/TopBar.tsx#L656)
- Galeria and Arquivos each exist as a **side-panel view** and as a **full-page screen** that uses the Meu Dia slot. — [App.tsx L3270-3290, L3650-3663](../../src/App.tsx#L3650)
- The calendar is a rail and nav "place" and also a page in the tree. The rail button opens the first calendar page found, or creates one. — [App.tsx L1383-1389](../../src/App.tsx#L1383)

**Many destinations competing**
- The rail has 9–11 icons in 3 groups. The right-click fallback menu lists about 12 entries plus submenus. The palette's "Nova página" popovers and menus each list 12 page types. — [App.tsx L3155-3190](../../src/App.tsx#L3155); [Sidebar.tsx L1518-1534](../../src/components/Sidebar.tsx#L1518)
- The palette mixes 7 sections: actions (about 60 entries depending on context), insert, typography, folders, notes, events and templates. — [CommandPalette.tsx L177, L352-1290](../../src/components/CommandPalette.tsx#L352)

**Deep or dense structure**
- The tree is Folder › Subfolder (no limit) › Category › Page › Subpage (no limit). Indentation is capped at 3 levels. — [useNotes.ts L1719-1733](../../src/hooks/useNotes.ts#L1719); [Sidebar.tsx L1145, L1310](../../src/components/Sidebar.tsx#L1310)
- The stage has a priority chain of 6 kinds of content plus 12 page renderers. Its "Meu Dia slot" is shared by 3 screens (Meu Dia, Galeria, Arquivos). — [App.tsx L3644-3700](../../src/App.tsx#L3644)
- Settings has 8 tabs, and the Navegação tab alone has 6 layout controls. — [AppSettingsModal.tsx L110-119](../../src/components/AppSettingsModal.tsx#L110)

**Calming measures already in the code**
- The quiet TopBar tools (hidden until hover), the fixed format toolbar off by default (layout revision 1), the tab bar shown only with 2+ tabs, chrome that dims while typing, rail items that can be hidden, and Meu Dia cards that can be hidden. — [index.css L20329-20347](../../src/index.css#L20329); [storage.ts L55-59](../../src/lib/storage.ts#L55); [App.tsx L3477-3483, L2938-2944](../../src/App.tsx#L2938)

### Inferences
- On desktop, most redundancy is now between **keyboard, palette and right-click** paths and the visible controls, which is typical of power-user apps. The visible duplicates still on screen are mainly the search surfaces and the Galeria/Arquivos view-vs-screen pair.
- On mobile the redundancy is more visible: two drawer openers, Meu Dia in both the bar and the drawer, and two different search UIs. Two destinations are also missing from the visible UI: Galeria/Arquivos and Galáxia are reachable only through the palette.
- Back navigation is asymmetric. Desktop has in-app history (`Alt+←/→` and top-bar arrows), but Android back does not use it.

### Gaps
- No usability data or analytics exist in the repo to show which entry points people actually use.
- The KnowledgeGraphModal, FolderOverview and PageQuickMenu internals were only skimmed. PageQuickMenu items found: Configurações…, Criar subpágina, Duplicar, Proteger com PIN, Bloquear agora, Desbloquear, Excluir ([PageQuickMenu.tsx](../../src/components/PageQuickMenu.tsx)).
