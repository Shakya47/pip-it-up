import { THEME_BG_ALPHA_THRESHOLD, THEME_DARK_LUMINANCE_THRESHOLD } from './constants';
export type PipTheme = 'light' | 'dark';

/**
 * Parses color strings like "rgb(255, 255, 255)", "rgba(0, 0, 0, 0)", "#fff", "#ffffff".
 * Returns { r, g, b, a } or null if transparent / unparseable.
 */
export function parseColor(colorStr: string): { r: number; g: number; b: number; a: number } | null {
  if (!colorStr || colorStr === 'transparent' || colorStr === 'inherit') {
    return null;
  }

  const trimmed = colorStr.trim().toLowerCase();

  // rgba? (r, g, b[, a])
  const rgbaMatch = trimmed.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/);
  if (rgbaMatch) {
    const r = parseInt(rgbaMatch[1], 10);
    const g = parseInt(rgbaMatch[2], 10);
    const b = parseInt(rgbaMatch[3], 10);
    const a = rgbaMatch[4] !== undefined ? parseFloat(rgbaMatch[4]) : 1;
    return { r, g, b, a };
  }

  // Hex #fff or #ffffff
  if (trimmed.startsWith('#')) {
    const hex = trimmed.slice(1);
    if (hex.length === 3) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      return { r, g, b, a: 1 };
    }
    if (hex.length === 6) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      return { r, g, b, a: 1 };
    }
  }

  return null;
}

/**
 * Computes standard relative luminance of an RGB triplet:
 * L = 0.2126 * R + 0.7152 * G + 0.0722 * B
 * Normalized to 0..255 (or 0..1 when divided by 255).
 */
export function calculateLuminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Pure DOM utility that inspects a document and detects whether it prefers
 * or displays a 'light' or 'dark' theme.
 *
 * Algorithm:
 * 1. Background: walks [document.body, document.documentElement] for the first computed
 *    background color with alpha > THEME_BG_ALPHA_THRESHOLD.
 *    If found: luminance < THEME_DARK_LUMINANCE_THRESHOLD -> 'dark', otherwise 'light'.
 * 2. Transparent background safeguard: if both are transparent, the background says nothing,
 *    so explicit signals on <html>/<body> decide: class="dark" / data-theme="dark" -> 'dark',
 *    class="light" / data-theme="light" -> 'light'.
 * 3. Fallback: window.matchMedia('(prefers-color-scheme: dark)'), rather than assuming dark.
 */
export function detectInheritedTheme(targetDoc?: Document | null): PipTheme {
  if (typeof window === 'undefined' && !targetDoc) {
    return 'dark';
  }

  const doc = targetDoc ?? (typeof document !== 'undefined' ? document : null);
  if (!doc) {
    return 'dark';
  }

  const docEl = doc.documentElement;
  const body = doc.body;

  // 1. What the user actually sees: the first non-transparent background in [body, docEl]
  const win = doc.defaultView || (typeof window !== 'undefined' ? window : null);
  if (win && typeof win.getComputedStyle === 'function') {
    for (const el of [body, docEl]) {
      if (!el) continue;
      try {
        const computed = win.getComputedStyle(el);
        const bg = computed.backgroundColor;
        const parsed = parseColor(bg);

        // Non-transparent background found
        if (parsed && parsed.a > THEME_BG_ALPHA_THRESHOLD) {
          const lum = calculateLuminance(parsed.r, parsed.g, parsed.b);
          return lum < THEME_DARK_LUMINANCE_THRESHOLD ? 'dark' : 'light';
        }
      } catch {
        // Restricted / cross-origin iframe security fallback
      }
    }
  }

  // 2. Both backgrounds transparent: use explicit class or attribute signals
  for (const el of [docEl, body]) {
    if (!el) continue;
    const classList = el.classList;
    if (classList && typeof classList.contains === 'function') {
      if (classList.contains('dark')) return 'dark';
      if (classList.contains('light')) return 'light';
    }

    const themeAttr = el.getAttribute?.('data-theme') ||
      el.getAttribute?.('data-mode') ||
      el.getAttribute?.('data-color-mode');
    if (themeAttr) {
      const lower = themeAttr.toLowerCase();
      if (lower.includes('dark')) return 'dark';
      if (lower.includes('light')) return 'light';
    }
  }

  // 3. Fallback to OS prefers-color-scheme
  if (win && typeof win.matchMedia === 'function') {
    try {
      const mql = win.matchMedia('(prefers-color-scheme: dark)');
      return mql.matches ? 'dark' : 'light';
    } catch {
      // Fallback
    }
  }

  return 'dark';
}
