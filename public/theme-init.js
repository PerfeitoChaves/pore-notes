(function () {
  var theme = 'light';
  var surface = 'jabuticaba';
  var iconAccent = 'theme';
  var customAccent = '#7c3aed';
  var density = 'comfortable';
  var uiFont = 'figtree';
  var motion = 'fluid';
  var lineHeight = 'relaxed';
  var sheet = 'plain';
  var contrast = 'normal';
  var transparency = 'on';
  var caret = 'ink';
  var VALID_SURFACES = {
    jabuticaba: true,
    pure: true,
    paper: true,
    oled: true,
    sepia: true,
    nord: true,
    sage: true,
    rose: true,
    midnight: true,
  };
  var VALID_ICON_ACCENTS = {
    theme: true,
    cobalt: true,
    terracotta: true,
    amber: true,
    emerald: true,
    violet: true,
    rose: true,
    cyan: true,
    mono: true,
    custom: true,
  };
  var VALID_SHEETS = {
    plain: true,
    lined: true,
    dotted: true,
    grid: true,
    legal: true,
    cornell: true,
    elevated: true,
    bordered: true,
  };
  var VALID_FONTS = {
    figtree: true,
    inter: true,
    plex: true,
    space: true,
    jetbrains: true,
    fira: true,
    newsreader: true,
    lora: true,
    caveat: true,
  };
  function migrateFont(val) {
    if (val === 'sans') return 'inter';
    if (val === 'mono') return 'jetbrains';
    if (val === 'serif') return 'newsreader';
    if (typeof val === 'string' && VALID_FONTS[val]) return val;
    return 'figtree';
  }
  function normalizeHex(val) {
    if (typeof val !== 'string') return null;
    var m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(val.trim());
    if (!m) return null;
    var hex = m[1].length === 3 ? m[1].replace(/./g, function (c) { return c + c; }) : m[1];
    return '#' + hex.toLowerCase();
  }
  try {
    var raw = localStorage.getItem('pore.prefs.v1');
    if (raw) {
      var prefs = JSON.parse(raw);
      if (prefs) {
        // Same one-time move to the new defaults as normalizeUserPrefs (LAYOUT_REV 2),
        // so the first paint after updating is already in the new look.
        if (!(prefs.layoutRev >= 2)) {
          if (prefs.surfaceTone === 'pure') prefs.surfaceTone = 'jabuticaba';
          if ((prefs.uiFont || prefs.font) === 'inter') prefs.uiFont = 'figtree';
        }
        if (prefs.themePreference === 'system' && window.matchMedia) {
          theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
        } else if (prefs.themePreference === 'dark' || prefs.themePreference === 'light') {
          theme = prefs.themePreference;
        } else if (prefs.theme === 'dark' || prefs.theme === 'light') {
          theme = prefs.theme;
        }
        if (typeof prefs.surfaceTone === 'string' && VALID_SURFACES[prefs.surfaceTone]) {
          surface = prefs.surfaceTone;
        }
        if (typeof prefs.iconAccent === 'string' && VALID_ICON_ACCENTS[prefs.iconAccent]) {
          iconAccent = prefs.iconAccent;
        }
        var hex = normalizeHex(prefs.customAccent);
        if (hex) {
          customAccent = hex;
        }
        if (typeof prefs.defaultSheetStyle === 'string' && VALID_SHEETS[prefs.defaultSheetStyle]) {
          sheet = prefs.defaultSheetStyle;
        }
        if (prefs.uiDensity === 'compact' || prefs.uiDensity === 'comfortable' || prefs.uiDensity === 'spacious') {
          density = prefs.uiDensity;
        }
        uiFont = migrateFont(prefs.uiFont || prefs.font);
        if (
          prefs.motionLevel === 'fluid' ||
          prefs.motionLevel === 'snappy' ||
          prefs.motionLevel === 'calm' ||
          prefs.motionLevel === 'minimal'
        ) {
          motion = prefs.motionLevel;
        }
        if (prefs.lineHeight === 'compact' || prefs.lineHeight === 'relaxed' || prefs.lineHeight === 'airy') {
          lineHeight = prefs.lineHeight;
        }
        if (prefs.contrast === 'high') {
          contrast = 'high';
        }
        if (prefs.reduceTransparency === true) {
          transparency = 'off';
        }
        if (prefs.caretAccent === true) {
          caret = 'accent';
        }
        if (typeof prefs.sidebarWidth === 'number' && isFinite(prefs.sidebarWidth)) {
          var sw = Math.max(220, Math.min(380, Math.round(prefs.sidebarWidth)));
          document.documentElement.style.setProperty('--sidebar-width', sw + 'px');
        }
      }
    }
  } catch (e) {}

  var ds = document.documentElement.dataset;
  ds.theme = theme;
  ds.surface = surface;
  ds.iconAccent = iconAccent;
  ds.density = density;
  ds.uiFont = uiFont;
  var reducedMotion = false;
  try {
    reducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch (e) {}
  ds.motion = motion;
  ds.springs = !reducedMotion && (motion === 'fluid' || motion === 'snappy') ? 'on' : 'off';
  ds.lineHeight = lineHeight;
  ds.sheet = sheet;
  ds.contrast = contrast;
  ds.transparency = transparency;
  ds.caret = caret;

  if (iconAccent === 'custom') {
    var rootStyle = document.documentElement.style;
    rootStyle.setProperty('--icon-accent', customAccent);
    rootStyle.setProperty(
      '--icon-accent-soft',
      'color-mix(in srgb, ' + customAccent + ' ' + (theme === 'dark' ? 20 : 15) + '%, transparent)',
    );
  }

  try {
    var isStandalone =
      typeof window.matchMedia === 'function' &&
      (window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: window-controls-overlay)').matches);
    var isDesktopQuery = window.location.search.indexOf('desktop=1') !== -1;
    if (isStandalone || isDesktopQuery) {
      ds.runtime = 'desktop';
    }
  } catch (e) {}
})();
