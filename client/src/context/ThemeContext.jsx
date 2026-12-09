import { createContext, useContext, useEffect, useState } from 'react';

const ThemeContext = createContext(null);
const STORAGE_KEY = 'trustvault_theme';

export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      // Ignore storage access errors
    }
    return 'light';
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  function toggleTheme() {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}

export function ThemeToggleButton({ compact = false, variant = 'ghost' }) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      className={`btn btn-sm theme-toggle-btn ${variant === 'sidebar' ? 'theme-toggle-sidebar' : ''}`}
      aria-label={isDark ? 'Switch to Bright Mode' : 'Switch to Dark Mode'}
      title={isDark ? 'Switch to Bright Mode' : 'Switch to Dark Mode'}
    >
      <span aria-hidden="true">{isDark ? '☀️' : '🌙'}</span>
      {!compact && <span>{isDark ? 'Bright Mode' : 'Dark Mode'}</span>}
    </button>
  );
}
