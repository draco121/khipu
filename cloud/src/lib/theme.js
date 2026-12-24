import { useCallback, useEffect, useState } from 'react';

const THEME_KEY = 'vigill_theme';
const THEME_EVENT = 'vigill-theme-change';

export function getInitialTheme() {
  if (typeof document !== 'undefined') {
    if (document.documentElement.classList.contains('dark')) return 'dark';
  }
  try {
    const stored = window.localStorage.getItem(THEME_KEY);
    if (stored === 'dark' || stored === 'light') return stored;
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
  } catch {
    // Ignore restricted storage
  }
  return 'light';
}

export function applyTheme(next) {
  const mode = next === 'dark' ? 'dark' : 'light';
  const root = document.documentElement;
  root.classList.toggle('dark', mode === 'dark');
  root.style.colorScheme = mode;
  try {
    window.localStorage.setItem(THEME_KEY, mode);
  } catch {
    // Ignore restricted storage
  }
  window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: mode }));
  return mode;
}

export function useTheme() {
  const [theme, setThemeState] = useState(getInitialTheme);

  useEffect(() => {
    const onTheme = (e) => {
      if (e?.detail === 'dark' || e?.detail === 'light') {
        setThemeState(e.detail);
      }
    };
    const onStorage = (e) => {
      if (e.key === THEME_KEY && (e.newValue === 'dark' || e.newValue === 'light')) {
        document.documentElement.classList.toggle('dark', e.newValue === 'dark');
        document.documentElement.style.colorScheme = e.newValue;
        setThemeState(e.newValue);
      }
    };
    window.addEventListener(THEME_EVENT, onTheme);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(THEME_EVENT, onTheme);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const setTheme = useCallback((next) => {
    setThemeState(applyTheme(next));
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => applyTheme(prev === 'dark' ? 'light' : 'dark'));
  }, []);

  return { theme, setTheme, toggleTheme, isDark: theme === 'dark' };
}
