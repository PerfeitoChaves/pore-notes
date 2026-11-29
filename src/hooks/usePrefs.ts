import { startTransition, useCallback, useEffect, useRef, useState } from 'react';
import {
  clampFontSize,
  getDefaultPrefs,
  loadPrefs,
  normalizeAutoLockMinutes,
  resolveSystemTheme,
  savePrefs,
} from '../lib/storage';
import { primeSidebarOpenState } from '../lib/motion';
import type { EditorFont, ThemeMode, UserPrefs, ViewMode } from '../types/note';

export function usePrefs() {
  const [prefs, setPrefs] = useState<UserPrefs>(() => loadPrefs());
  const [focusMode, setFocusMode] = useState(false);
  // Sidebar state the user asked for most recently. It can run ahead of
  // `prefs.sidebarOpen` while the low-priority re-render is still pending.
  const desiredSidebarOpenRef = useRef(prefs.sidebarOpen);
  const focusModeRef = useRef(focusMode);
  focusModeRef.current = focusMode;

  useEffect(() => {
    desiredSidebarOpenRef.current = prefs.sidebarOpen;
  }, [prefs.sidebarOpen]);

  useEffect(() => {
    const root = document.documentElement;
    const ds = root.dataset;
    // Only write what actually changed: touching attributes on <html>, even
    // with the same value, can invalidate styles for the whole document. That
    // used to cost a full style recalc every time the sidebar was toggled.
    const setData = (key: string, value: string) => {
      if (ds[key] !== value) ds[key] = value;
    };
    setData('theme', prefs.theme);
    setData('surface', prefs.surfaceTone);
    setData('density', prefs.uiDensity);
    setData('uiFont', prefs.uiFont);
    setData('motion', prefs.motionLevel);
    setData('lineHeight', prefs.lineHeight);
    setData('sheet', prefs.defaultSheetStyle);
    const sidebarWidth = `${prefs.sidebarWidth}px`;
    if (root.style.getPropertyValue('--sidebar-width') !== sidebarWidth) {
      root.style.setProperty('--sidebar-width', sidebarWidth);
    }
    savePrefs(prefs);
  }, [prefs]);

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

  // Opening/closing the sidebar starts its CSS transition right away and
  // re-renders the rest of the app at low priority (see lib/motion.ts).
  const setSidebarOpen = useCallback((sidebarOpen: boolean) => {
    desiredSidebarOpenRef.current = sidebarOpen;
    if (!focusModeRef.current) primeSidebarOpenState(sidebarOpen);
    startTransition(() => {
      setPrefs((prev) =>
        prev.sidebarOpen === sidebarOpen ? prev : { ...prev, sidebarOpen },
      );
    });
  }, []);

  const toggleSidebar = useCallback(() => {
    setSidebarOpen(!desiredSidebarOpenRef.current);
  }, [setSidebarOpen]);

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
