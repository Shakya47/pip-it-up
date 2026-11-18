import { useSyncExternalStore } from 'react';
import { detectInheritedTheme, type PipTheme } from '@pip-it-up/core';

/** Root attributes that commonly carry a theme. Watched on both `<html>` and `<body>`. */
const THEME_ATTRIBUTES = ['class', 'style', 'data-theme', 'data-mode', 'data-color-mode'];

/**
 * Server and first hydration render. The server can't see the user's theme, so it renders a
 * fixed value and the client corrects it right after hydration, without a mismatch warning.
 */
const SERVER_THEME: PipTheme = 'dark';

const subscribe = (onChange: () => void): (() => void) => {
  if (typeof document === 'undefined') return () => {};
  const controller = new AbortController();

  let observer: MutationObserver | null = null;
  try {
    observer = new MutationObserver(onChange);
    const options = { attributes: true, attributeFilter: THEME_ATTRIBUTES };
    observer.observe(document.documentElement, options);
    if (document.body) observer.observe(document.body, options);
  } catch {}

  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      window
        .matchMedia('(prefers-color-scheme: dark)')
        .addEventListener('change', onChange, { signal: controller.signal });
    } catch {}
  }

  return () => {
    observer?.disconnect();
    controller.abort();
  };
};

const getSnapshot = (): PipTheme => detectInheritedTheme(document);
const getServerSnapshot = (): PipTheme => SERVER_THEME;

/**
 * Reactively detects whether the host document displays a 'light' or 'dark' theme.
 *
 * Tracks:
 * - `.dark` / `.light` class changes on `<html>` and `<body>`
 * - `data-theme` / `data-mode` / `data-color-mode` attribute changes
 * - OS `(prefers-color-scheme: dark)` changes
 *
 * SSR-safe: renders 'dark' on the server and during hydration, then the real theme.
 */
export function useInheritedTheme(): PipTheme {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
