import { useSyncExternalStore } from 'react';
import { detectInheritedTheme, type PipTheme } from '@pip-it-up/core';

const THEME_ATTRS = ['class', 'style', 'data-theme', 'data-mode', 'data-color-mode'];

const subscribe = (onChange: () => void): (() => void) => {
  if (typeof document === 'undefined') return () => {};
  const controller = new AbortController();

  let observer: MutationObserver | null = null;
  try {
    observer = new MutationObserver(onChange);
    const opts = { attributes: true, attributeFilter: THEME_ATTRS };
    observer.observe(document.documentElement, opts);
    if (document.body) observer.observe(document.body, opts);
  } catch {
    // MutationObserver restricted or headless DOM fallback
  }

  try {
    window?.matchMedia?.('(prefers-color-scheme: dark)')
      ?.addEventListener?.('change', onChange, { signal: controller.signal });
  } catch {
    // MatchMedia unsupported fallback
  }

  return () => {
    observer?.disconnect();
    controller.abort();
  };
};

const getSnapshot = (): PipTheme => detectInheritedTheme(document);
const getServerSnapshot = (): PipTheme => 'dark';

/**
 * Reactively detects whether the host document displays a 'light' or 'dark' theme.
 */
export function useInheritedTheme(): PipTheme {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
