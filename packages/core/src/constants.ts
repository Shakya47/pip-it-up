/**
 * Interval (ms) for polling `pipWindow.closed`.
 * Required because some browsers do not reliably fire `pagehide`/`unload` when the PiP
 * window is closed via the OS window chrome.
 */
export const CLOSE_POLL_MS = 250;

/**
 * Height (px) of the draggable header injected into `electron-window` popups.
 * Big enough for a 14px close glyph plus padding; small enough not to eat PiP content area.
 * Kept in sync with the injected header CSS and the auto-size calculation.
 */
export const DRAG_HEADER_HEIGHT_PX = 24;

/**
 * Minimum size difference (px) before `electron-window` auto-sizing calls `resizeTo()`.
 * Sub-pixel rounding (`Math.ceil` on fractional rects) can differ by 1px between ticks;
 * ignoring changes of 2px or less stops resize ping-pong from rounding noise.
 */
export const RESIZE_TOLERANCE_PX = 2;

/**
 * Minimum background alpha for `detectInheritedTheme` to trust a computed background color.
 * Below this the background is effectively transparent and says nothing about the theme,
 * so detection falls through to the next element or to `prefers-color-scheme`.
 */
export const THEME_BG_ALPHA_THRESHOLD = 0.05;

/**
 * Luminance cut-off (0–255 scale) between dark and light backgrounds.
 * 128 is the midpoint of the 8-bit range: backgrounds below it read as dark.
 */
export const THEME_DARK_LUMINANCE_THRESHOLD = 128;
