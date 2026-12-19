import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { springsOn } from '../lib/motion/runtime';
import { syncWindowFrame } from '../lib/windowFrame';
import {
  clampFontSize,
  getDefaultPrefs,
  loadPrefs,
  normalizeAutoLockMinutes,
  resolveSystemTheme,
  savePrefs,
} from '../lib/storage';
import type { EditorFont, ThemeMode, UserPrefs, ViewMode } from '../types/note';

export function usePrefs() {
  const [prefs, setPrefs] = useState<UserPrefs>(() => loadPrefs());
  const [focusMode, setFocusMode] = useState(false);

  useLayoutEffect(() => {
    const ds = document.documentElement.dataset;
    ds.theme = prefs.theme;
    ds.surface = prefs.surfaceTone;
    ds.iconAccent = prefs.iconAccent;
    ds.density = prefs.uiDensity;
    ds.uiFont = prefs.uiFont;
    ds.motion = prefs.motionLevel;
    // Spring-only CSS rules key off this, so the system's reduced motion
    // switches them off even when the setting says Fluida.
    ds.springs = springsOn() ? 'on' : 'off';
    ds.lineHeight = prefs.lineHeight;
    ds.sheet = prefs.defaultSheetStyle;
    ds.contrast = prefs.contrast;
    ds.transparency = prefs.reduceTransparency ? 'off' : 'on';
    ds.caret = prefs.caretAccent ? 'accent' : 'ink';
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--sidebar-width', `${prefs.sidebarWidth}px`);
    // A custom accent is any colour the user picks, so it is set inline
    // rather than through one of the preset [data-icon-accent] rules.
    if (prefs.iconAccent === 'custom') {
      rootStyle.setProperty('--icon-accent', prefs.customAccent);
      rootStyle.setProperty(
        '--icon-accent-soft',
        `color-mix(in srgb, ${prefs.customAccent} ${prefs.theme === 'dark' ? 20 : 15}%, transparent)`,
      );
    } else {
      rootStyle.removeProperty('--icon-accent');
      rootStyle.removeProperty('--icon-accent-soft');
    }
    // The Windows app paints its title bar in the colour now at the top of the page.
    syncWindowFrame();
  }, [prefs]);

  useEffect(() => {
    savePrefs(prefs);
  }, [prefs]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => {
      document.documentElement.dataset.springs = springsOn() ? 'on' : 'off';
    };
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    if (
      prefs.themePreference !== 'system' ||
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function'
    ) {
      return;
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const sync = () => {
      const nextTheme = mq.matches ? 'dark' : 'light';
      setPrefs((prev) =>
        prev.themePreference === 'system' && prev.theme !== nextTheme
          ? { ...prev, theme: nextTheme }
          : prev,
      );
    };
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, [prefs.themePreference]);

  const updatePrefs = useCallback((patch: Partial<UserPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      if (patch.themePreference === 'system') {
        next.theme = resolveSystemTheme();
      } else if (patch.themePreference === 'light' || patch.themePreference === 'dark') {
        next.theme = patch.themePreference;
      } else if (patch.theme && patch.themePreference === undefined) {
        next.themePreference = patch.theme;
      }
      return next;
    });
  }, []);

  const resetPrefs = useCallback(() => {
    setPrefs(getDefaultPrefs());
  }, []);

  const setTheme = useCallback((theme: ThemeMode) => {
    setPrefs((prev) => ({ ...prev, theme, themePreference: theme }));
  }, []);

  const toggleTheme = useCallback(() => {
    setPrefs((prev) => {
      const nextTheme: ThemeMode = prev.theme === 'light' ? 'dark' : 'light';
      return { ...prev, theme: nextTheme, themePreference: nextTheme };
    });
  }, []);

  const setFont = useCallback((font: EditorFont) => {
    setPrefs((prev) => ({ ...prev, font }));
  }, []);

  const setFontSize = useCallback((fontSize: number) => {
    setPrefs((prev) => ({ ...prev, fontSize: clampFontSize(fontSize) }));
  }, []);

  const stepFontSize = useCallback((delta: number) => {
    setPrefs((prev) => ({ ...prev, fontSize: clampFontSize(prev.fontSize + delta) }));
  }, []);

  const setViewMode = useCallback((viewMode: ViewMode) => {
    setPrefs((prev) => ({ ...prev, viewMode }));
  }, []);

  const toggleReadWrite = useCallback(() => {
    setPrefs((prev) => ({
      ...prev,
      viewMode: prev.viewMode === 'read' ? 'blocks' : 'read',
    }));
  }, []);

  const setSidebarOpen = useCallback((sidebarOpen: boolean) => {
    setPrefs((prev) => ({ ...prev, sidebarOpen }));
  }, []);

  const toggleSidebar = useCallback(() => {
    setPrefs((prev) => ({ ...prev, sidebarOpen: !prev.sidebarOpen }));
  }, []);

  const setAutoLockMinutes = useCallback((minutes: number) => {
    setPrefs((prev) => ({ ...prev, autoLockMinutes: normalizeAutoLockMinutes(minutes) }));
  }, []);

  const setLockOnHide = useCallback((lockOnHide: boolean) => {
    setPrefs((prev) => ({ ...prev, lockOnHide }));
  }, []);

  const toggleLockOnHide = useCallback(() => {
    setPrefs((prev) => ({ ...prev, lockOnHide: !prev.lockOnHide }));
  }, []);

  const setTypingAnimation = useCallback((typingAnimation: boolean) => {
    setPrefs((prev) => ({ ...prev, typingAnimation }));
  }, []);

  const toggleTypingAnimation = useCallback(() => {
    setPrefs((prev) => ({ ...prev, typingAnimation: !prev.typingAnimation }));
  }, []);

  const applyPrefs = useCallback((next: UserPrefs) => {
    setPrefs(next);
  }, []);

  const toggleFocusMode = useCallback(() => {
    setFocusMode((prev) => !prev);
  }, []);

  return {
    prefs,
    focusMode,
    setFocusMode,
    toggleFocusMode,
    updatePrefs,
    resetPrefs,
    setTheme,
    toggleTheme,
    setFont,
    setFontSize,
    stepFontSize,
    setViewMode,
    toggleReadWrite,
    setSidebarOpen,
    toggleSidebar,
    setAutoLockMinutes,
    setLockOnHide,
    toggleLockOnHide,
    setTypingAnimation,
    toggleTypingAnimation,
    applyPrefs,
  };
}
