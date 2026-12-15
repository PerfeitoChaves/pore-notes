(function () {
  var theme = 'light';
  var surface = 'pure';
  var iconAccent = 'theme';
  var density = 'comfortable';
  var uiFont = 'inter';
  var motion = 'fluid';
  var lineHeight = 'relaxed';
  var sheet = 'plain';
  var VALID_SURFACES = {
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
  try {
    var raw = localStorage.getItem('pore.prefs.v1');
    if (raw) {
      var prefs = JSON.parse(raw);
      if (prefs) {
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
        if (typeof prefs.defaultSheetStyle === 'string' && VALID_SHEETS[prefs.defaultSheetStyle]) {
          sheet = prefs.defaultSheetStyle;
        }
        if (prefs.uiDensity === 'compact' || prefs.uiDensity === 'comfortable' || prefs.uiDensity === 'spacious') {
          density = prefs.uiDensity;
        }
        if (typeof prefs.uiFont === 'string' && prefs.uiFont) {
          uiFont = prefs.uiFont;
        }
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

  function activateFonts() {
    var link = document.getElementById('pore-gfonts');
    if (link && link.media !== 'all') {
      link.media = 'all';
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', activateFonts, { once: true });
  } else {
    activateFonts();
  }
})();
