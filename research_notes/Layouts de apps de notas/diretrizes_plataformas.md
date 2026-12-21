# Official platform guidance on adaptive navigation layouts (Material 3 / Android, Apple HIG, Windows / Fluent, VS Code), as of late 2026

Scope: the concrete rules each platform publishes for navigation structure, so a cross-platform notes app (web, Windows desktop, Android phone and tablet, possibly iOS later) can be checked against them. Research date: 2026-12-14. Unless noted, pages were fetched directly on that date. Apple pages were read through the HIG JSON data endpoints, which return the same text as the rendered pages. m3.material.io renders only in JavaScript and could not be fetched, so Material guidance comes from Google's Android developer docs (which implement and quote M3) and from secondary reporting where marked.

## Material Design 3 (incl. M3 Expressive): window size classes, bar vs rail vs drawer, destination counts, canonical layouts and panes

### Takeaway
Material 3 / Android now defines five width classes: compact <600dp, medium 600–839, expanded 840–1199, large 1200–1599 and extra-large ≥1600dp. The large and extra-large classes are new, added for desktop and connected displays. Compact windows (in either width or height) use a navigation bar with 3–5 destinations. Everything wider uses a navigation rail; the collapsed rail holds 3–7 items and can carry a FAB or menu in its header. Material 3 Expressive (May 2025) deprecated the navigation drawer in favour of the expanded navigation rail, and replaced the original navigation bar with a shorter "flexible" bar. The three canonical layouts are list-detail, supporting pane and feed. List-detail shows two panes only from expanded width (≥840dp).

### Cited Findings
**Window size classes**
- Width breakpoints: Compact <600dp ("99.96% of phones in portrait"); Medium 600dp ≤ w < 840dp (tablets in portrait, large unfolded inner displays in portrait); Expanded 840dp ≤ w < 1200dp (tablets in landscape); Large 1200dp ≤ w < 1600dp ("Large tablet displays"); Extra-large ≥1600dp ("Desktop displays"). — [Android Developers: Use window size classes](https://developer.android.com/develop/ui/compose/layouts/adaptive/use-window-size-classes)
- Height breakpoints: Compact <480dp ("99.78% of phones in landscape"); Medium 480dp ≤ h < 900dp; Expanded ≥900dp. — [Android Developers: Use window size classes](https://developer.android.com/develop/ui/compose/layouts/adaptive/use-window-size-classes)
- Compact, medium and expanded map to the Material Design breakpoints. "Additionally, large and extra-large breakpoints have been added to better target desktop and connected displays." To get them in Compose, call `currentWindowAdaptiveInfo(supportLargeAndXLargeWidth = true)`. — [Android Developers: Use window size classes](https://developer.android.com/develop/ui/compose/layouts/adaptive/use-window-size-classes)
- "Available width is usually more important than available height." The docs also warn that for phones in landscape the width is medium but the height is compact, "in which case two pane layouts are not practical." — [Android Developers: Use window size classes](https://developer.android.com/develop/ui/compose/layouts/adaptive/use-window-size-classes)
- Size classes "are not intended for isTablet-type logic". They are based on the app's window, not the device, and "can change throughout the lifetime of your app" (split screen, desktop windowing, fold/unfold). — [Android Developers: Use window size classes](https://developer.android.com/develop/ui/compose/layouts/adaptive/use-window-size-classes)
- Testing advice: "first optimize your layout for the expanded width size class … Then decide what layout makes sense for the medium width size class." — [Android Developers: Use window size classes](https://developer.android.com/develop/ui/compose/layouts/adaptive/use-window-size-classes)

**Bar vs rail vs drawer**
- `NavigationSuiteScaffold` defaults to a **navigation bar "if the width or height is compact or if the device is in tabletop posture"** and a **navigation rail "for everything else"**. It switches automatically when the window size changes at runtime. — [Android Developers: Build adaptive navigation](https://developer.android.com/develop/ui/compose/layouts/adaptive/build-adaptive-navigation)
- The same page gives an override example: "if your app shows a single large pane of content for a feed, the app could use a permanent navigation drawer for expanded windows". `NavigationSuiteType.NavigationDrawer` is still offered. This conflicts with the M3 Expressive drawer deprecation below. — [Android Developers: Build adaptive navigation](https://developer.android.com/develop/ui/compose/layouts/adaptive/build-adaptive-navigation)
- "The navigation bar can hold three to five navigation destinations across the same hierarchy level. This component translates to the navigation rail for large screens." — [Android Developers (design): Layouts and navigation patterns](https://developer.android.com/design/ui/mobile/guides/layout-and-content/layout-and-nav-patterns)
- "Although the navigation drawer can hold more than five navigation destinations, the pattern isn't as ideal as the navigation bar. This is because users must reach for the top bar on compact sizes." — [Android Developers (design): Layouts and navigation patterns](https://developer.android.com/design/ui/mobile/guides/layout-and-content/layout-and-nav-patterns)
- Do: "Adjust your navigation to use a nav rail on large screens." Don't: "Use a bottom navigation bar on large screen sizes." "Medium sizes can use the nav rail or horizontal navigation items." On a phone cover screen, "a navigation rail might be more ergonomic." — [Android Developers (design): Layouts and navigation patterns](https://developer.android.com/design/ui/mobile/guides/layout-and-content/layout-and-nav-patterns)
- The same design page still says "The navigation bar and modal navigation drawer are used as primary navigation patterns", which predates or ignores the Expressive drawer deprecation (see the next bullets). — [Android Developers (design): Layouts and navigation patterns](https://developer.android.com/design/ui/mobile/guides/layout-and-content/layout-and-nav-patterns)

**Material 3 Expressive changes (May 2025)**
- The navigation drawer "is being deprecated in the Material 3 expressive update" (quoting Google). Google recommends the expanded navigation rail instead, which has "mostly the same functionality of the navigation drawer" and adapts better across window size classes. — [9to5Google, 2025-05-14 (secondary, quoting m3.material.io)](https://9to5google.com/2025/05/14/material-3-expressive-navigation/)
- The "original navigation bar" is deprecated and replaced by the shorter "flexible navigation bar", which "supports horizontal navigation items in medium windows" (label beside icon). — [9to5Google, 2025-05-14 (secondary)](https://9to5google.com/2025/05/14/material-3-expressive-navigation/)
- The navigation rail comes in collapsed and expanded configurations. The expanded rail can show "secondary destinations not visible when collapsed". The rail is for "medium, expanded, large, or extra-large window sizes." — [9to5Google, 2025-05-14 (secondary)](https://9to5google.com/2025/05/14/material-3-expressive-navigation/)
- Conflict: a third-party Material-based design system (SAP Fiori for Android v26.4) reportedly still recommends a permanent standard drawer, or a rail that expands into a modal drawer, for windows wider than 1200dp. Search snippets also describe SAP's own drawer page as "being deprecated with M3 Expressive". I could not fetch the SAP page (HTTP 403), so this is unverified. — [SAP Fiori for Android: Navigation drawer usage (search snippet only)](https://www.sap.com/design-system/fiori-design-android/v26-4/components/m3-standard-components/navigation-drawer/usage)

**Rail details (Compose `WideNavigationRail`, the M3 Expressive rail, material3 1.5.0+)**
- "Wide navigation rails provide access to primary destinations in apps when using tablet and desktop screens." — [Android API reference: WideNavigationRail](https://developer.android.com/reference/kotlin/androidx/compose/material3/WideNavigationRail.composable)
- "When collapsed, the rail should display three to seven navigation items." "When expanded, the rail should display at least three navigation items." — [Android API reference: WideNavigationRail](https://developer.android.com/reference/kotlin/androidx/compose/material3/WideNavigationRail.composable)
- The rail takes an optional header "containing a menu button, a FloatingActionButton, and/or a logo". "The header will always be at the top." "Each destination is typically represented by an icon and a text label." — [Android API reference: WideNavigationRail](https://developer.android.com/reference/kotlin/androidx/compose/material3/WideNavigationRail.composable)
- The official sample says the expand/collapse header button "should have a tooltip" and "must announce the expanded or collapsed state of the rail for accessibility". The sample text adds: "For any compact screen dimensions, use a Navigation Bar instead." A modal variant (`ModalWideNavigationRail`) also exists. — [Android API reference: WideNavigationRail](https://developer.android.com/reference/kotlin/androidx/compose/material3/WideNavigationRail.composable)

**Actions / FAB**
- "For actions of the highest importance, a FAB provides a large and prominent button for the user. Provide only one action at a time at this level." Use Scaffold "to pin a FAB, to ensure it's always visible even when scrolling." Secondary actions go in the top bar or inline near related content. Infrequent actions go in an overflow menu. — [Android Developers (design): Layouts and navigation patterns](https://developer.android.com/design/ui/mobile/guides/layout-and-content/layout-and-nav-patterns)
- Tabs and the bottom app bar are "secondary navigation patterns" for supplementing primary navigation or for child views. — [Android Developers (design): Layouts and navigation patterns](https://developer.android.com/design/ui/mobile/guides/layout-and-content/layout-and-nav-patterns)

**Canonical layouts and pane behaviour**
- **List-detail:** "Expanded-width displays … accommodate both the list and detail at the same time." "Medium- and compact-width displays show either the list or the detail." When only the detail is visible, back "redisplays the list." — [Android Developers: Canonical layouts](https://developer.android.com/develop/ui/compose/layouts/adaptive/canonical-layouts)
- List-detail state rules on resize:
  - Two panes narrowing to medium/compact: "the detail pane remains visible and the list pane is hidden."
  - Detail-only widening to expanded: list and detail are shown, and the list marks the selected item.
  - List-only widening to expanded: "the list and a placeholder detail pane are shown together."
  — [Android Developers: Canonical layouts](https://developer.android.com/develop/ui/compose/layouts/adaptive/canonical-layouts)
- List-detail back handling on small windows: use a `BackHandler` to go from detail back to list. This handler "is not part of the overall app navigation since the handler is dependent on the window size class and selected detail state." The API is `ListDetailPaneScaffold` with `rememberListDetailPaneScaffoldNavigator`. — [Android Developers: Canonical layouts](https://developer.android.com/develop/ui/compose/layouts/adaptive/canonical-layouts)
- **Supporting pane:** the primary area is "typically about two thirds" of the window. Placement by width:
  - Compact: "place the supporting content below the main content or inside a bottom sheet".
  - Medium: "split the display space equally".
  - Expanded: "give 70% of the space to the main content, 30% to the supporting content."
  Supporting content "is meaningful only in relation to the primary content", for example "a document … accompanied by reviewer comments". API: `SupportingPaneScaffold`. — [Android Developers: Canonical layouts](https://developer.android.com/develop/ui/compose/layouts/adaptive/canonical-layouts)
- **Feed:** a grid of equivalent items that adapts "from a single, scrolling column to a multi-column scrolling feed". The example uses `GridCells.Adaptive(minSize = 180.dp)`. — [Android Developers: Canonical layouts](https://developer.android.com/develop/ui/compose/layouts/adaptive/canonical-layouts)

### Inferences
- For a notes app, list-detail (note list + editor) is the obvious canonical layout. By Google's rule, the second pane appears only at ≥840dp. Between 600 and 839dp (tablet portrait, foldable inner display), the app should still show a single pane, with back going from editor to list.
- A backlinks / outline / properties side panel next to the editor matches the supporting pane pattern: 70/30 at expanded, 50/50 at medium, bottom sheet at compact.
- An app that currently uses a navigation drawer as its main navigation on tablet or desktop is out of step with M3 Expressive. The current recommendation is a collapsed rail (3–7 items) that expands to show secondary items, such as notebooks or tags.
- On phones, the navigation bar (3–5 items) remains the M3 pattern. The Expressive deprecation leaves no explicit drawer replacement on compact screens.
- Google's own pages disagree on drawers: the Compose sample still shows a permanent drawer, and the design page still names the "modal navigation drawer". A layout audit should flag drawer use as "deprecated in M3 Expressive, still supported by the APIs" rather than as an outright violation.

### Gaps
- m3.material.io pages (navigation bar, rail, drawer, canonical layouts, Expressive specs) could not be fetched because the site renders only in JavaScript. So I have no primary verification of exact Expressive dimensions (flexible bar height, collapsed/expanded rail widths), of the official "deprecated" label wording on the drawer page, or of M3's own pane-count rules for the large and extra-large classes (for example, three panes at ≥1600dp).
- I could not confirm whether M3 specifies list-detail as two panes at medium width. The Android page says one pane at medium.
- The SAP Fiori pages (a secondary mirror of M3) returned HTTP 403.

## Android platform: predictive back, edge-to-edge (targetSdk 35/36), gesture navigation and edge-swipe conflicts

### Takeaway
At targetSdk 35, edge-to-edge is enforced on Android 15+ devices. At targetSdk 36 the opt-out attribute is deprecated and ignored on Android 16+ devices. Also at targetSdk 36, predictive back system animations are on by default, `onBackPressed` is not called and `KEYCODE_BACK` is not dispatched, so back handling must go through `OnBackPressedCallback` / `OnBackInvokedCallback` (Compose: `BackHandler` / `PredictiveBackHandler`). The left and right screen edges belong to the system back gesture. Apps should keep swipeable UI out of system gesture insets, and should use `setSystemGestureExclusionRects` only for specific elements. The bottom home gesture cannot be excluded.

### Cited Findings
**Edge-to-edge**
- "Once you target SDK 35 or higher on a device running Android 15 or higher, your app is displayed edge-to-edge." Top app bars "should stretch to the top edge … behind the status bar". Bottom app bars and navigation bars "should also stretch to the bottom edge … behind the navigation bar." — [Android Developers: Edge-to-edge (Views)](https://developer.android.com/develop/ui/views/layout/edge-to-edge)
- When targeting SDK 35+, "The system status bar and gesture navigation bars are transparent, but the three-button navigation bar is translucent." "Don't create a translucent gesture navigation bar." — [Android Developers: Edge-to-edge (Views)](https://developer.android.com/develop/ui/views/layout/edge-to-edge)
- There are three inset types: system bars (for tappable views that must not be obscured), display cutout, and "System gesture insets: for gesture-navigational areas used by the system that take priority over your app." — [Android Developers: Edge-to-edge (Views)](https://developer.android.com/develop/ui/views/layout/edge-to-edge)
- The docs give an example of a FAB "partially obscured by the navigation bar", fixed by applying `systemBars()` insets as margins. — [Android Developers: Edge-to-edge (Views)](https://developer.android.com/develop/ui/views/layout/edge-to-edge)
- "On Android 10 or later, system gesture insets contain a bottom inset for the home gesture, and a left and right inset for the back gestures." Use them "to move or pad swipeable views away from the edges", for example bottom sheets, game swipes and `ViewPager2` carousels. — [Android Developers: Edge-to-edge (Views)](https://developer.android.com/develop/ui/views/layout/edge-to-edge)
- Material components that handle insets automatically: `BottomAppBar`, `BottomNavigationView`, `NavigationRailView`, `NavigationView`. `AppBarLayout` does not and needs `fitsSystemWindows="true"`. — [Android Developers: Edge-to-edge (Views)](https://developer.android.com/develop/ui/views/layout/edge-to-edge)
- In desktop windowing mode, "the system-drawn caption bar is always visible at the top of the window". Use `systemBars()` (which includes the caption bar) or `captionBar()`. — [Android Developers: Edge-to-edge (Views)](https://developer.android.com/develop/ui/views/layout/edge-to-edge)
- **targetSdk 36:** "`R.attr#windowOptOutEdgeToEdgeEnforcement` is deprecated and disabled, and your app can't opt-out of going edge-to-edge". The attribute still works on Android 15 devices. — [Android 16 behavior changes (targetSdk 36)](https://developer.android.com/about/versions/16/behavior-changes-16)

**Predictive back**
- "Starting with Android 15, the developer option for predictive back animations is no longer available." System animations (back-to-home, cross-task, cross-activity) appear for apps that opted in. — [Android Developers: Predictive back gesture](https://developer.android.com/guide/navigation/custom-back/predictive-back-gesture)
- **targetSdk 36 on Android 16+:** "the predictive back system animations (back-to-home, cross-task, and cross-activity) are enabled by default. Additionally, `onBackPressed` is not called and `KeyEvent.KEYCODE_BACK` is not dispatched anymore." The temporary opt-out is `android:enableOnBackInvokedCallback="false"` on `<application>` or `<activity>`. — [Android 16 behavior changes](https://developer.android.com/about/versions/16/behavior-changes-16)
- "Intercepting back events from `KeyEvent.KEYCODE_BACK` is no longer supported" (the keycode itself is not deprecated). Migrate to `OnBackPressedCallback` (AndroidX Activity 1.6.0+) or `OnBackInvokedCallback`. In Compose, use `PredictiveBackHandler` (activity-compose 1.8.0+) for progress-driven animations, or `BackHandler`. — [Android Developers: Predictive back gesture](https://developer.android.com/guide/navigation/custom-back/predictive-back-gesture)
- "If your app enables an `OnBackPressedCallback` or an `OnBackInvokedCallback` with `PRIORITY_DEFAULT` or `PRIORITY_OVERLAY`, the predictive back animations don't run … Don't create these callbacks to run business logic or to log." On Android 16+, use `PRIORITY_SYSTEM_NAVIGATION_OBSERVER` for non-consuming observation. — [Android Developers: Predictive back gesture](https://developer.android.com/guide/navigation/custom-back/predictive-back-gesture)
- Callbacks should be enabled from observable UI state, with a single responsibility each. They are evaluated innermost-first: for example, a form "Are you sure…" handler, then a screen-level `BackHandler`, then the `NavHost`, then the system (back-to-home at the root). — [Android Developers: Predictive back gesture](https://developer.android.com/guide/navigation/custom-back/predictive-back-gesture)
- "We strongly recommend that you implement predictive back navigation as soon as possible. Otherwise, users might experience unexpected behavior in a future release of Android." — [Android Developers: Predictive back gesture](https://developer.android.com/guide/navigation/custom-back/predictive-back-gesture)

**Gesture conflicts**
- "The new system gesture for back is an inward swipe from either the left or the right edge of the screen. This might interfere with app navigation elements in those areas." To keep edge elements working, "opt out of the back gesture selectively" with `View.setSystemGestureExclusionRects(List<Rect>)` (API 29+, also in `ViewCompat`). Update the rects in `onLayout` / `onDraw`. — [Android Developers: Gesture navigation](https://developer.android.com/develop/ui/views/touch-and-input/gestures/gesturenav)
- "The `DrawerLayout` and `SeekBar` components support automatic opt-out behavior out of the box." — [Android Developers: Gesture navigation](https://developer.android.com/develop/ui/views/touch-and-input/gestures/gesturenav)
- Home and quick-switch gestures at the bottom: "Apps can't opt out of these gestures as they can with the back gesture." Use `getMandatorySystemGestureInsets()` to learn the thresholds. Apps without a view hierarchy "must make sure to only exclude these areas when necessary". — [Android Developers: Gesture navigation](https://developer.android.com/develop/ui/views/touch-and-input/gestures/gesturenav)

**Large screens at targetSdk 36 (related layout requirement)**
- "For apps targeting Android 16 (API level 36), orientation, resizability, and aspect ratio restrictions no longer apply on displays with smallest width >= 600dp." `screenOrientation`, `resizeableActivity`, `min/maxAspectRatio` and `setRequestedOrientation()` are ignored there. — [Android 16 behavior changes](https://developer.android.com/about/versions/16/behavior-changes-16)
- The opt-out property `PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY` "is temporary and won't apply when targeting API level 37." — [Android 16 behavior changes](https://developer.android.com/about/versions/16/behavior-changes-16)

### Inferences
- A notes app on Android must not rely on a left-edge swipe to open a sidebar or drawer as a primary affordance, because it competes with system back. Use a visible button or the rail. If an edge swipe is kept, exclude only a small region. `DrawerLayout` does this automatically; a custom Compose drawer needs `Modifier.systemGestureExclusion`, which I did not verify this session.
- Swipe-to-delete or swipe-to-archive on note rows should keep its start zone inside the system gesture insets padding. Otherwise a swipe starting at the screen edge becomes "back".
- The list-detail back step (editor to list on small windows) should be a `BackHandler` / `PredictiveBackHandler` that is enabled only while the detail pane is shown alone. Leaving it always enabled suppresses the system back-to-home animation.
- A WebView-based Android shell should check that no code path relies on `onBackPressed` or on intercepting `KEYCODE_BACK` once it targets SDK 36.
- At targetSdk 36 on tablets, a portrait lock is ignored, so the tablet layout must work in every orientation and in resizable windows.

### Gaps
- The often-cited cap on exclusion rects (about 200dp of vertical exclusion per edge; the excess is ignored) is not on the gesture navigation page I fetched. It should be verified in the `View.setSystemGestureExclusionRects` reference before quoting it.
- I did not fetch the Compose insets page (`WindowInsets.systemGestures`, `Modifier.systemGestureExclusion`) or the edge-to-edge *design* page (system bar protection, scrims).
- Android 17 / API 37 target-SDK requirements beyond the resizability note were not researched.

## Apple Human Interface Guidelines: tab bars, sidebars, split views, toolbars, iOS 26 Liquid Glass

### Takeaway
Apple uses tab bars for navigation only; actions go in toolbars. Apple sets no hard tab count, but says fewer is easier, the "More" overflow tab should be avoided, and customizable default sets should be five or fewer. Tabs need short single-word labels and should never be hidden or disabled. On iPad the tab bar sits near the top and can convert to a sidebar. Sidebars should show at most two levels; deeper hierarchies should use a split view with a content column. Liquid Glass (iOS/iPadOS/macOS 26) makes tab bars and sidebars float above content. It adds tab-bar minimize-on-scroll, a dedicated trailing search tab and a bottom accessory. HIG pages were updated for Liquid Glass in July and December 2025, and again in June 2026.

### Cited Findings
**Tab bars**
- "Use a tab bar to support navigation, not to provide actions." For controls that act on the current view, "use a toolbar instead." — [Apple HIG: Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars)
- Number of tabs: "Use the appropriate number of tabs required to help people navigate your app … keep in mind that it's generally easier to navigate among fewer tabs." "Avoid overflow tabs": the trailing tab becomes a More tab, which "makes it harder for people to reach and notice content". "If you let people select their own tabs, aim for a default list of five or fewer to preserve continuity between compact and regular view sizes." — [Apple HIG: Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars)
- "Make sure the tab bar is visible when people navigate to different sections of your app". The exception is modal views. "Don't disable or hide tab bar buttons, even when their content is unavailable … If a section is empty, explain why." — [Apple HIG: Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars)
- "Include tab labels to help with navigation." "Use single words whenever possible." Prefer filled SF Symbols. Icons sit above labels in compact views and side by side in regular views. "Reserve badges for critical information." — [Apple HIG: Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars)
- iPadOS: "The system displays a tab bar near the top of the screen," either fixed or "with a button that converts it to a sidebar". "Prefer a tab bar for navigation." More complex apps can offer conversion to a sidebar (`TabViewStyle.sidebarAdaptable`). "Let people customize the tab bar." For a sidebar with no tab-bar option, use a navigation split view. — [Apple HIG: Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars)
- Liquid Glass (iOS): "A tab bar floats above content at the bottom of the screen. Its items rest on a Liquid Glass background that allows content beneath to peek through." Tab bars with an attached accessory can minimize on scroll (`TabBarMinimizeBehavior`). "A tab bar can include a dedicated search tab at the trailing end." — [Apple HIG: Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars)
- Tab bars change log: July 28, 2025 "Added guidance for Liquid Glass"; December 16, 2025 "Updated guidance for Liquid Glass"; June 8, 2026 "Updated terminology and art". macOS: "No additional considerations." — [Apple HIG: Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars)

**Sidebars**
- "A sidebar requires a large amount of vertical and horizontal space." When space is limited, "a more compact control such as a tab bar may provide a better navigation experience." Many apps can use the adaptable tab bar/sidebar instead of choosing one. — [Apple HIG: Sidebars](https://developer.apple.com/design/human-interface-guidelines/sidebars)
- "In general, show no more than two levels of hierarchy in a sidebar. When a data hierarchy is deeper than two levels, consider using a split view interface that includes a content list between the sidebar items and detail view." — [Apple HIG: Sidebars](https://developer.apple.com/design/human-interface-guidelines/sidebars)
- Further sidebar guidance:
  - "Consider letting people hide the sidebar" but "Avoid hiding the sidebar by default to ensure that it remains discoverable."
  - On iPadOS, people expect the built-in edge swipe to hide or show it.
  - "Group hierarchy with disclosure controls."
  - "let people customize the contents of a sidebar."
  - Use familiar symbols.
  — [Apple HIG: Sidebars](https://developer.apple.com/design/human-interface-guidelines/sidebars)
- macOS sidebars:
  - Consider auto-collapsing the sidebar when the window shrinks.
  - Offer a show/hide button or View-menu commands.
  - "Avoid putting critical information or actions at the bottom of a sidebar", because windows are often moved so that their bottom edge is hidden.
  — [Apple HIG: Sidebars](https://developer.apple.com/design/human-interface-guidelines/sidebars)
- Liquid Glass: "sidebars can float above content in the Liquid Glass layer". "Extend visually rich content beneath the sidebar" (`backgroundExtensionEffect()`). Change log: June 9, 2025 added content-extension guidance; June 8, 2026 updated icon-color and adaptable-sidebar guidance. — [Apple HIG: Sidebars](https://developer.apple.com/design/human-interface-guidelines/sidebars)

**Split views**
- Typical use: show multiple hierarchy levels at once. Selecting in the primary pane shows content in the secondary pane, with an optional tertiary pane. "In iPadOS, a split view can include either two vertical panes, like Mail, or three vertical panes, like Keynote." — [Apple HIG: Split views](https://developer.apple.com/design/human-interface-guidelines/split-views)
- "To support navigation, persistently highlight the current selection in each pane that leads to the detail view." — [Apple HIG: Split views](https://developer.apple.com/design/human-interface-guidelines/split-views)
- "Prefer using a split view in a regular — not a compact — environment" (iPhone portrait is compact). "Account for narrow, compact, and intermediate window widths" because iPad windows resize fluidly. — [Apple HIG: Split views](https://developer.apple.com/design/human-interface-guidelines/split-views)
- macOS split views:
  - Set min/max pane sizes so the divider stays visible.
  - "Consider letting people hide a pane": for example, hide navigators to focus on editing.
  - "Provide multiple ways to reveal hidden panes", such as a toolbar button or a menu command with a keyboard shortcut.
  - "Prefer the thin divider style" (1 pt).
  — [Apple HIG: Split views](https://developer.apple.com/design/human-interface-guidelines/split-views)
- Split views change log: June 9, 2025 "Added iOS and iPadOS platform considerations". The page has no Liquid Glass-specific guidance. — [Apple HIG: Split views](https://developer.apple.com/design/human-interface-guidelines/split-views)

**Hit targets**
- Default and minimum control sizes: iOS/iPadOS 44×44 pt default, 28×28 pt minimum; macOS 28×28 default, 20×20 minimum; visionOS 60×60 default, 28×28 minimum. Padding: "about 12 points" around bezeled elements and "about 24 points" around elements without a bezel. — [Apple HIG: Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility)

### Inferences
- In an iOS port of a notes app, "New note" must not be a tab. It belongs in a toolbar, or as an in-content primary button. The tab bar should list sections such as Notes, Search and Settings, with a trailing search tab in iOS 26 style.
- On iPad, the iOS 26-era pattern is a sidebar-adaptable tab view, or a `NavigationSplitView` with sidebar (notebooks/tags), content list (notes) and detail (editor). Notebooks nested deeper than two levels argue for the three-column split view rather than deep sidebar trees.
- The rules on hiding the sidebar and providing multiple ways to reveal hidden panes (button, menu command, shortcut) match a VS Code-style "toggle sidebar" well, and apply to the Windows and web builds too.

### Gaps
- The HIG Toolbars page (including Liquid Glass toolbar grouping) and the Layout page were not fetched. No toolbar-specific rules (item counts, grouping, placement in iOS 26) are verified here.
- I found no Apple guidance giving a hard maximum tab count for iPhone. The older "five tabs before More" behaviour is implied only by the "five or fewer" customization advice and the More-tab overflow description.

## Microsoft Windows (WinUI / Fluent): NavigationView (left, top, compact rail) and title bar

### Takeaway
`NavigationView` is the standard top-level navigation control for Windows apps. Use **Top** navigation for 5 or fewer equally important categories, and **Left** for 5–10. By default (Auto) it shows an expanded left pane at ≥1008 epx, an icon-only `LeftCompact` rail at 641–1007 epx, and a hamburger-only `LeftMinimal` at ≤640 epx. Settings and footer items sit at the bottom of the pane, and two hierarchy levels is ideal. The standard title bar is 32px tall, or 48px when it hosts a centred search box or an account picture.

### Cited Findings
- NavigationView "provides top-level navigation for your app. It adapts to a variety of screen sizes and supports both top and left navigation styles." It suits "organizing access to many navigation categories". The page was updated 2026-10-02. — [Microsoft Learn: NavigationView](https://learn.microsoft.com/en-us/windows/apps/design/controls/navigationview)
- When to use Top: "You have 5 or fewer top-level navigation categories that are equally important"; when you need all options on screen; when you want more space for content; or when "Icons cannot clearly describe your app's navigation categories." — [Microsoft Learn: NavigationView](https://learn.microsoft.com/en-us/windows/apps/design/controls/navigationview)
- When to use Left: "You have 5-10 equally important top-level navigation categories" and want them "very prominent". — [Microsoft Learn: NavigationView](https://learn.microsoft.com/en-us/windows/apps/design/controls/navigationview)
- `LeftCompact`: "The pane shows only icons until opened … When opened, the pane overlays the content." `LeftMinimal`: "Only the menu button is shown until the pane is opened." — [Microsoft Learn: NavigationView](https://learn.microsoft.com/en-us/windows/apps/design/controls/navigationview)
- Auto adaptive defaults:
  - "An expanded left pane on large window widths (1008px or greater)."
  - "A left, icon-only, nav pane (LeftCompact) on medium window widths (641px to 1007px)."
  - "Only a menu button (LeftMinimal) on small window widths (640px or less)."
  The breakpoints are set with `CompactModeThresholdWidth` and `ExpandedModeThresholdWidth`. — [Microsoft Learn: NavigationView](https://learn.microsoft.com/en-us/windows/apps/design/controls/navigationview)
- Alternative patterns:
  - "minimal" (expanded on large, menu button otherwise), when you want more content space or "categories cannot be clearly represented with icons".
  - "compact" (icon rail on medium and small), when "It is important to always show all navigation options on screen" and categories "can be clearly represented with icons".
  - "Top to left": switch from Top to LeftMinimal on narrow windows rather than letting equally important items collapse into overflow.
  — [Microsoft Learn: NavigationView](https://learn.microsoft.com/en-us/windows/apps/design/controls/navigationview)
- Content margins: "12px margins for your content area when NavigationView is in Minimal mode and 24px margins otherwise." — [Microsoft Learn: NavigationView](https://learn.microsoft.com/en-us/windows/apps/design/controls/navigationview)
- Footer and settings:
  - The pane includes an optional AutoSuggestBox for app-level search and an optional Settings item (`IsSettingsVisible`).
  - `FooterMenuItems` place items at the end of the pane, before Settings.
  - "Only Navigation items should be placed in FooterMenuItems"; other footer content goes in `PaneFooter`.
  - All items share one selection model.
  — [Microsoft Learn: NavigationView](https://learn.microsoft.com/en-us/windows/apps/design/controls/navigationview)
- Hierarchy: "we recommend keeping your app's navigation hierarchy shallow. We believe two levels is ideal for usability and comprehension." — [Microsoft Learn: NavigationView](https://learn.microsoft.com/en-us/windows/apps/design/controls/navigationview)
- Back and invocation:
  - The built-in back button does not navigate on its own; it raises `BackRequested`. Bind `IsBackEnabled` to `Frame.CanGoBack`.
  - In Minimal or Compact mode, back closes the open pane first.
  - `ItemInvoked` re-fires on the already-selected item, so avoid reload and duplicate back-stack entries.
  — [Microsoft Learn: NavigationView](https://learn.microsoft.com/en-us/windows/apps/design/controls/navigationview)
- Title bar:
  - "The standard title bar has a height of 32px."
  - "All empty space in the title bar … should be draggable."
  - Right-click shows the system menu; double-click toggles maximize.
  - Title-bar elements are semi-transparent when the window is inactive.
  - The back button goes left of the icon/title.
  - Global search: a search box "centered to the window. Increase the size of the title bar to 48px". An account picture goes left of the caption controls, also at 48px.
  - Tab-based apps may use the title bar space with caption controls anchored right.
  - Page updated 2026-07-14.
  — [Microsoft Learn: Windows app title bar](https://learn.microsoft.com/en-us/windows/apps/design/basics/titlebar-design)
- Touch target: "In general, set your touch target size to 7.5mm square range (40x40 pixels on a 135 PPI display at a 1.0x scaling plateau)." Frequently used targets should be larger, and targets with severe error consequences need more padding. — [Microsoft Learn: Targeting](https://learn.microsoft.com/en-us/windows/apps/design/input/guidelines-for-targeting)

### Inferences
- An "activity rail + side view" desktop layout maps onto NavigationView `LeftCompact` (icon rail) next to an app-owned side panel. Microsoft's "compact" pattern is appropriate only if every rail icon is self-explanatory; otherwise labels (expanded Left) or tooltips are needed.
- Windows breakpoints (640/1007 epx) do not match Material's (600/840dp). A cross-platform web/desktop app should pick one set and apply it consistently. Material's is better documented for pane decisions; Windows' is specific to the nav pane.
- If the Windows build hosts global search in a custom title bar, Microsoft's guidance is a 48px title bar with a centred search box, keeping the empty title-bar areas draggable.

### Gaps
- The Fluent 2 web design system (fluent2.microsoft.design) and the Windows "Navigation design basics" page were not fetched. Any Fluent-wide rule on maximum top-level items beyond NavigationView's 5 / 5–10 is unverified.
- I did not verify whether WinUI exposes a newer "TitleBar" control (Windows App SDK 1.7+) with different height guidance.

## VS Code workbench model (activity bar, primary/secondary sidebar, panel) as a desktop reference

### Takeaway
VS Code's UX guidelines describe the Activity Bar as "a core navigation surface". Each Activity Bar item is a View Container that opens the Primary Sidebar; the Secondary Sidebar and the Panel are auxiliary locations users can drag views into. The published rules are short: match the built-in icon style, don't duplicate icons, don't use an Activity Bar item to open a webview, avoid too many view containers, keep views to about 3–5, and don't turn something that could be a command into a sidebar view.

### Cited Findings
- Activity Bar: "The Activity Bar is a core navigation surface in VS Code." Primary Sidebar: "renders one or more Views" and is tightly coupled: "Clicking on a contributed Activity Bar Item (read: View Container) opens up the Primary Sidebar." — [VS Code UX Guidelines: Overview](https://code.visualstudio.com/api/ux-guidelines/overview)
- Secondary Sidebar: users can "drag views like the Terminal or the Problems view to the Secondary Sidebar to customize their layout." Panel: "another area for exposing View Containers" (Terminal, Problems, Output), shown one tab at a time. Views "can be dragged around to other areas of the interface." — [VS Code UX Guidelines: Overview](https://code.visualstudio.com/api/ux-guidelines/overview)
- Toolbars are scoped to their container:
  - View Toolbar: view-specific actions.
  - Sidebar Toolbar: whole-container actions.
  - Editor Toolbar: actions for one editor.
  - Panel Toolbar: changes with the selected view.
  - Status Bar: left items are workspace-scoped, right items are file-scoped.
  — [VS Code UX Guidelines: Overview](https://code.visualstudio.com/api/ux-guidelines/overview)
- Activity Bar Do: "Use an icon that matches the default Activity Bar item icon style"; "Use a clear, obvious name for the View Container." Don't: "Duplicate an existing icon"; "Use an Activity Bar item to open a Webview Panel." — [VS Code UX Guidelines: Activity Bar](https://code.visualstudio.com/api/ux-guidelines/activity-bar)
- Sidebar Do: "Group related Views and content together"; "Use clear, descriptive names." Don't: "Use an excessive number of View Containers"; "Use an excessive number of Views" ("3-5 is a comfortable max for most screen sizes"); "Add content to the Sidebar that could be a simple Command"; "Repeat existing functionality." — [VS Code UX Guidelines: Sidebars](https://code.visualstudio.com/api/ux-guidelines/sidebars)
- The Primary Sidebar is high-visibility, but "too much contributed UI can lead to a cluttered experience." The Secondary Sidebar is "normally considered an auxiliary location"; "extensions cannot contribute Views directly to it by default." With one view, that view's actions move into the Sidebar Toolbar. "Be careful to not add too many actions." — [VS Code UX Guidelines: Sidebars](https://code.visualstudio.com/api/ux-guidelines/sidebars)

### Inferences
- For a notes app copying this model: rail items should each open one side view (Files/Notebooks, Search, Tags, Outline…). One-shot actions such as "New note" or "Sync" should not be rail items; they belong in a toolbar, the command palette or a FAB-equivalent. This matches Apple's "tabs are navigation, not actions" and M3's "one FAB action" rules.
- About 3–5 views per side container, and a small number of rail items, is consistent across VS Code (3–5 views), M3 (3–7 collapsed rail items) and Windows (≤5 top / 5–10 left).
- The VS Code rail is icon-only with hover tooltips. The guidelines do not mandate labels, unlike Apple and M3, so an icon-only rail is acceptable on desktop by VS Code precedent. On touch (Android tablets) it diverges from M3's icon-plus-label norm.

### Gaps
- The VS Code pages fetched give no icon size, label/tooltip rule or maximum Activity Bar item count. The product icon size (codicons, typically 16 or 24px) was not verified.
- The "Views", "Panel" and "Status Bar" guideline subpages were not fetched individually.

## Cross-platform rules of thumb: max top-level destinations, icon-only vs labelled, primary action (FAB) placement, touch targets

### Takeaway
Every platform converges on roughly 3–5 primary destinations on small screens: M3 bar 3–5, Apple "five or fewer" and no More tab, Windows Top ≤5. Larger screens and rails allow up to about 7 (M3 collapsed rail) or 10 (Windows Left). Labels are expected on mobile (Apple, M3). Icon-only rails are acceptable only where icons are unambiguous (Windows compact) or with tooltips on desktop (VS Code, M3 rail header tooltip). Use exactly one primary action. On Android it goes in a FAB (in the rail header on wide screens), on Apple in a toolbar, never as a tab. Minimum touch targets: Android 48×48dp, Apple 44×44pt default (28pt minimum), Windows 7.5mm (~40×40 epx).

### Cited Findings
| Rule | Material 3 / Android | Apple HIG | Windows | VS Code |
|---|---|---|---|---|
| Primary destinations (small screens) | Nav bar 3–5 — [Android design](https://developer.android.com/design/ui/mobile/guides/layout-and-content/layout-and-nav-patterns) | Fewer is easier; customizable default ≤5; avoid More tab — [HIG Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars) | Top ≤5 equally important — [NavigationView](https://learn.microsoft.com/en-us/windows/apps/design/controls/navigationview) | n/a |
| Destinations (wide screens) | Collapsed rail 3–7; expanded ≥3 — [WideNavigationRail](https://developer.android.com/reference/kotlin/androidx/compose/material3/WideNavigationRail.composable) | Sidebar ≤2 hierarchy levels — [HIG Sidebars](https://developer.apple.com/design/human-interface-guidelines/sidebars) | Left 5–10; 2 hierarchy levels ideal — [NavigationView](https://learn.microsoft.com/en-us/windows/apps/design/controls/navigationview) | 3–5 views per container — [VS Code Sidebars](https://code.visualstudio.com/api/ux-guidelines/sidebars) |
| Labels | Destinations "typically" icon + text label — [WideNavigationRail](https://developer.android.com/reference/kotlin/androidx/compose/material3/WideNavigationRail.composable) | "Include tab labels"; single words — [HIG Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars) | Icon-only (LeftCompact) only if categories "can be clearly represented with icons"; otherwise Top or Minimal — [NavigationView](https://learn.microsoft.com/en-us/windows/apps/design/controls/navigationview) | Clear container names; icon style matches built-ins — [VS Code Activity Bar](https://code.visualstudio.com/api/ux-guidelines/activity-bar) |
| Primary action | One FAB action at a time; pinned with Scaffold — [Android design](https://developer.android.com/design/ui/mobile/guides/layout-and-content/layout-and-nav-patterns); FAB in rail header, top — [WideNavigationRail](https://developer.android.com/reference/kotlin/androidx/compose/material3/WideNavigationRail.composable) | Tab bar is "not to provide actions"; use a toolbar — [HIG Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars) | (no FAB concept found) | Don't add sidebar content "that could be a simple Command" — [VS Code Sidebars](https://code.visualstudio.com/api/ux-guidelines/sidebars) |
| Touch target | ≥48×48dp; smaller OK for mouse/trackpad — [Android accessibility](https://developer.android.com/guide/topics/ui/accessibility/apps) | iOS 44×44pt default / 28×28 min; macOS 28/20 — [HIG Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility) | 7.5mm ≈ 40×40 px at 1.0x — [Windows Targeting](https://learn.microsoft.com/en-us/windows/apps/design/input/guidelines-for-targeting) | n/a |

- Android: "For precise input (mouses and trackpads), the touch target can be smaller." Every icon-only control needs a `contentDescription` that describes purpose, for example "Submit", not "Submit button". — [Android Developers: Make apps more accessible](https://developer.android.com/guide/topics/ui/accessibility/apps)
- Edge-to-edge FAB placement: a FAB must be offset by system bar insets so the navigation bar doesn't obscure it. — [Android Developers: Edge-to-edge](https://developer.android.com/develop/ui/views/layout/edge-to-edge)
- Apple spacing: about 12pt padding around bezeled controls and about 24pt around unbezeled ones. — [Apple HIG: Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility)

**Deprecated or changed items to flag in an audit (2025–2026)**
- M3 navigation drawer: deprecated in M3 Expressive; use the expanded navigation rail. The "original" navigation bar was replaced by the flexible navigation bar. — [9to5Google (secondary)](https://9to5google.com/2025/05/14/material-3-expressive-navigation/)
- `windowOptOutEdgeToEdgeEnforcement`: deprecated and disabled for targetSdk 36. — [Android 16 behavior changes](https://developer.android.com/about/versions/16/behavior-changes-16)
- `onBackPressed()` / intercepting `KEYCODE_BACK`: not called or dispatched at targetSdk 36. `enableOnBackInvokedCallback="false"` is a temporary opt-out. — [Android 16 behavior changes](https://developer.android.com/about/versions/16/behavior-changes-16)
- Predictive back developer option: removed in Android 15; animations always on for opted-in apps. — [Predictive back](https://developer.android.com/guide/navigation/custom-back/predictive-back-gesture)
- Orientation and resizability locks on sw≥600dp: ignored at targetSdk 36. The opt-out ends at API 37. — [Android 16 behavior changes](https://developer.android.com/about/versions/16/behavior-changes-16)
- Apple tab bars: Liquid Glass floating tab bar, guidance added on 2025-07-28 and updated on 2025-12-16 and 2026-06-08. — [HIG Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars)

### Inferences
- A safe cross-platform default for a notes app:
  - Phone: 3–5 labelled destinations in a bottom bar (Android) or tab bar (iOS), and one primary "new note" action that is not a tab.
  - Tablet and desktop: a collapsed rail with 3–7 items and the primary action in the rail header (M3), or an icon rail with tooltips (Windows/VS Code), plus a collapsible side view.
  - Note list and editor: list-detail with two panes from ≥840dp.
- Icon-only rails are the main point where platforms disagree. M3 and Apple expect labels; Windows allows icon-only only for self-explanatory icons; VS Code is icon-only with tooltips. A rail that is icon-only on touch devices should at least show labels on its expanded state, and should provide tooltips and accessible names.
- A 48dp / 44pt / 40px floor means a dense desktop rail (for example 32px icon buttons) is acceptable for mouse input (Android explicitly allows smaller targets for precise pointers; macOS defaults to 28pt). It should grow to at least 44–48 when the same web UI runs on touch devices.

### Gaps
- I found no official cross-platform statement of a single "maximum top-level destinations" number; the table above is a synthesis.
- I did not verify M3's FAB placement rule for the compact layout (bottom-right above the nav bar) from m3.material.io, nor Expressive's newer "FAB menu" or "toolbar" components.
- Web-specific platform guidance (for example W3C/WCAG 2.2 target size, 24×24 CSS px minimum at AA) was outside the requested sources and was not researched.
