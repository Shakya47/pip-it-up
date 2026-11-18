---
'@pip-it-up/core': minor
'@pip-it-up/react': minor
---

### New Features & Improvements

- **Electron Issue #39633 Resolution & Popup Transport**:
  - Added native `about:blank` popup transport to `@pip-it-up/core` to prevent invisible ghost windows in Electron.
  - Added `@pip-it-up/core/electron` subpath exporting `registerPipItUpWindowHandler(webContents)` for main-process integration.
  - Safeguarded cross-realm DOM transitions (uses `appendChild` across documents instead of `moveBefore`).
  - Automatic root theme and style mirroring via `MutationObserver` (`class`, `style`, and `data-*` attributes).
  - Frameless draggable header bar (`-webkit-app-region: drag`) with Close button and `-webkit-app-region: no-drag !important` on interactive child elements.
  - Debounced loop-free `ResizeObserver` auto-sizing with silent `try/catch` fallback.
- **Deterministic AX DOM Attributes**:
  - Stamped `data-pip-state`, `data-pip-transport`, and `data-pip-anchor-id` via client-only layout effect for automated testing and agent inspection without SSR hydration mismatch warnings.
- **Universal Theme Awareness & Luminance Detection**:
  - Added pure DOM `detectInheritedTheme()` in `@pip-it-up/core` with transparent background traversal and OS media query fallbacks.
  - Automatically stamps `data-pip-theme="light" | "dark"` onto the PiP document root, synchronized via `MutationObserver`.
  - Added reactive `useInheritedTheme()` hook in `@pip-it-up/react`.
  - Electron draggable header bar synchronizes with `data-pip-theme` and `--pip-*` custom properties.
- **Auto-PiP Window Blur**:
  - Added `autoOpenOnWindowBlur?: boolean` to `useAutoPip` in `@pip-it-up/react`.

### Behaviour change in Electron

- With no `transport` set (or `transport: 'auto'`), `createPip` now detects Electron and uses the `electron-window` popup transport. Document PiP windows open but never render in Electron (electron/electron#39633), so this replaces a broken window with a working one. Set `transport: 'document-pip'` to keep the old behaviour.
- A blocked Electron popup rejects with the existing `ERR_WINDOW_CLOSED` code. `PipOpenErrorCode` is unchanged.
- `registerPipItUpWindowHandler` allows non-pip-it-up popups with Electron's defaults (OAuth, `target="_blank"`), and applies `alwaysOnTopLevel` to pip-it-up popups.

### Fixes in this release

- Electron auto-sizing measures a `fit-content` wrapper around the content, so the window fits the content and never grows in a loop.
- `<base href>` is skipped for opaque origins (`file://`), instead of writing `<base href="null/">`.
- `detectInheritedTheme` checks the visible background first and uses `.dark` / `data-theme` only when both backgrounds are transparent.
- `data-pip-theme` is stamped on the origin element too. `PipAnchor`'s `data-pip-state` / `data-pip-anchor-id` are set client-side only, and `useInheritedTheme` renders a fixed value on the server, so neither can cause a hydration mismatch.
- `useAutoPip`'s `autoOpenOnWindowBlur` ignores the blur caused by its own popup, and stops when `signal` aborts.
