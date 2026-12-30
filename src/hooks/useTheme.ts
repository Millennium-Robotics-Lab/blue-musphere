import { useCallback, useEffect, useState } from 'react';
import type { ThemeMode } from '@/types';

const STORAGE_KEY = 'musphere-theme';
const THEME_COLORS: Record<ThemeMode, string> = {
  dark: '#071630',
  light: '#3164a4',
};

function getInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {}
  if (typeof document !== 'undefined' && document.documentElement.classList.contains('dark')) {
    return 'dark';
  }
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'dark';
}

export function useTheme() {
  const [theme, setThemeState] = useState<ThemeMode>(getInitialTheme);

  const applyTheme = useCallback((next: ThemeMode) => {
    const dark = next === 'dark';
    const color = THEME_COLORS[next];
    const root = document.documentElement;
    root.classList.toggle('dark', dark);
    root.style.colorScheme = next;
    root.style.backgroundColor = color;
    if (document.body) {
      document.body.style.backgroundColor = color;
    }
    const existing = document.querySelector('meta[name="theme-color"]');
    if (existing?.getAttribute('content') !== color) {
      // Replace the meta node so iOS WebKit repaints browser and home-screen chrome on theme switches.
      const meta = document.createElement('meta');
      meta.name = 'theme-color';
      meta.content = color;
      if (existing) {
        existing.replaceWith(meta);
      } else {
        document.head.append(meta);
      }
    }
  }, []);

  useEffect(() => {
    applyTheme(theme);
  }, [theme, applyTheme]);

  const setTheme = useCallback((next: ThemeMode) => {
    setThemeState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {}
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  }, [theme, setTheme]);

  return { theme, isDark: theme === 'dark', setTheme, toggleTheme };
}
