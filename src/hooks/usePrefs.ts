import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { springsOn } from '../lib/motion/runtime';
import { syncWindowFrame } from '../lib/windowFrame';
import {
  PREFS_STORAGE_KEY,
  clampFontSize,
  getDefaultPrefs,
  getVisualResetPrefs,
  loadPrefs,
  normalizeAutoLockMinutes,
  normalizeUserPrefs,
  resolveSystemTheme,
  savePrefs,
} from '../lib/storage';
import type { EditorFont, ThemeMode, UserPrefs, ViewMode } from '../types/note';

export function usePrefs(options?: { readOnly?: boolean }) {
  const readOnly = Boolean(options?.readOnly);
  const [prefs, setPrefs] = useState<UserPrefs>(() => loadPrefs());
  const [focusMode, setFocusMode] = useState(false);
  const skipNextSaveRef = useRef(readOnly);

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
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }
    savePrefs(prefs);
  }, [prefs]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onStorage = (e: StorageEvent) => {
      if (e.key !== PREFS_STORAGE_KEY || !e.newValue) return;
      try {
        const parsed = JSON.parse(e.newValue) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
        const normalized = normalizeUserPrefs(parsed as Record<string, unknown>);
        skipNextSaveRef.current = true;
        setPrefs(normalized);
      } catch {
        // Ignore malformed cross-tab writes
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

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
      const merged = { ...prev, ...patch };
      if (patch.themePreference === 'system') {
        merged.theme = resolveSystemTheme();
      } else if (patch.themePreference === 'light' || patch.themePreference === 'dark') {
        merged.theme = patch.themePreference;
      } else if (patch.theme && patch.themePreference === undefined) {
        merged.themePreference = patch.theme;
      }
      return normalizeUserPrefs(merged as unknown as Record<string, unknown>);
    });
  }, []);

  const resetPrefs = useCallback(() => {
    setPrefs(getDefaultPrefs());
  }, []);

  const resetVisualPrefs = useCallback(() => {
    setPrefs((prev) => getVisualResetPrefs(prev));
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
      viewMode: prev.viewMode === 'markdown' ? 'blocks' : 'markdown',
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

  const toggleKeySound = useCallback(() => {
    setPrefs((prev) => ({ ...prev, keySound: !prev.keySound }));
  }, []);

  const applyPrefs = useCallback((next: UserPrefs) => {
    setPrefs(normalizeUserPrefs(next as unknown as Record<string, unknown>));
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
    resetVisualPrefs,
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
    toggleKeySound,
    applyPrefs,
  };
}
