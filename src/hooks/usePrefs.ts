import { useCallback, useEffect, useState } from 'react';
import { clampFontSize, loadPrefs, normalizeAutoLockMinutes, savePrefs } from '../lib/storage';
import type { EditorFont, ThemeMode, UserPrefs, ViewMode } from '../types/note';

export function usePrefs() {
  const [prefs, setPrefs] = useState<UserPrefs>(() => loadPrefs());
  const [focusMode, setFocusMode] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.theme = prefs.theme;
    savePrefs(prefs);
  }, [prefs]);

  const setTheme = useCallback((theme: ThemeMode) => {
    setPrefs((prev) => ({ ...prev, theme }));
  }, []);

  const toggleTheme = useCallback(() => {
    setPrefs((prev) => ({ ...prev, theme: prev.theme === 'light' ? 'dark' : 'light' }));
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
    applyPrefs,
  };
}
