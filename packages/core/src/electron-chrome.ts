import { DRAG_HEADER_HEIGHT_PX, RESIZE_TOLERANCE_PX } from './constants';

/**
 * Window chrome for the `electron-window` transport (works around electron/electron#39633,
 * where Document PiP windows open but never render in Electron).
 *
 * An `about:blank` popup opened from a frameless BrowserWindow has no title bar, so this
 * module supplies one: a draggable header, a Close button, and CSS that keeps interactive
 * elements clickable inside drag regions. It also auto-sizes the popup to its content.
 *
 * CSP note: everything here is a DOM-built element or a `<style>` with `textContent`. No
 * `innerHTML`, no inline event handler attributes. See docs/csp-and-trusted-types.md.
 */

const CHROME_CSS = `
button, a, input, textarea, select, label, [role="button"], [data-no-drag="true"] {
  -webkit-app-region: no-drag !important;
}

[data-pip-drag-header] {
  -webkit-app-region: drag;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: ${DRAG_HEADER_HEIGHT_PX}px;
  padding: 0 8px;
  box-sizing: border-box;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  font-size: 11px;
  user-select: none;
  width: 100%;
  background: var(--pip-bg, rgba(128, 128, 128, 0.08));
  color: var(--pip-fg, inherit);
  border-bottom: 1px solid var(--pip-border, rgba(128, 128, 128, 0.2));
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

[data-pip-theme="light"] [data-pip-drag-header] {
  background: var(--pip-bg, #f4f4f5);
  color: var(--pip-fg, #18181b);
  border-bottom: 1px solid var(--pip-border, #e4e4e7);
}

[data-pip-theme="dark"] [data-pip-drag-header] {
  background: var(--pip-bg, #09090b);
  color: var(--pip-fg, #f4f4f5);
  border-bottom: 1px solid var(--pip-border, #27272a);
}

[data-pip-drag-title] {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 500;
  opacity: 0.8;
  pointer-events: none;
}

[data-pip-drag-close] {
  -webkit-app-region: no-drag;
  cursor: pointer;
  border: none;
  background: transparent;
  color: inherit;
  padding: 0 4px;
  font-size: 14px;
  line-height: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0.6;
  border-radius: 4px;
  transition: opacity 0.15s ease, background-color 0.15s ease;
}

[data-pip-drag-close]:hover {
  opacity: 1;
}

[data-pip-theme="light"] [data-pip-drag-close]:hover {
  background: rgba(0, 0, 0, 0.07);
}

[data-pip-theme="dark"] [data-pip-drag-close]:hover {
  background: rgba(255, 255, 255, 0.12);
}

[data-pip-fit-content] {
  width: fit-content;
  height: fit-content;
}

[data-pip-fluid-root] {
  flex: 1 1 0%;
  min-height: 0;
  width: 100%;
  display: flex;
  flex-direction: column;
  overflow: auto;
}
`;

export interface ElectronChromeOptions {
  /** Inject the draggable header. Default true; `electron: { dragHeader: false }` turns it off. */
  dragHeader: boolean;
  title: string;
  onClose: () => void;
  /** The session signal: aborting it removes the Close button listener. */
  signal: AbortSignal;
}

/** Injects the no-drag safety CSS and, unless disabled, the drag header. */
export const injectElectronChrome = (win: Window, opts: ElectronChromeOptions): void => {
  try {
    const style = win.document.createElement('style');
    style.setAttribute('data-pip-drag-protection', 'true');
    style.textContent = CHROME_CSS;
    win.document.head.appendChild(style);
  } catch {
    // Window head access fallback
  }

  if (!opts.dragHeader) return;
  try {
    const header = win.document.createElement('div');
    header.setAttribute('data-pip-drag-header', 'true');

    const title = win.document.createElement('span');
    title.setAttribute('data-pip-drag-title', 'true');
    title.textContent = opts.title;
    header.appendChild(title);

    const closeBtn = win.document.createElement('button');
    closeBtn.setAttribute('type', 'button');
    closeBtn.setAttribute('aria-label', 'Close Picture-in-Picture');
    closeBtn.setAttribute('data-pip-drag-close', 'true');
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => opts.onClose(), { signal: opts.signal });
    header.appendChild(closeBtn);

    win.document.body.prepend(header);
  } catch {
    // Window body access fallback
  }
};

const createBodyWrapper = (win: Window, attr: string): { el: HTMLElement; dispose: () => void } => {
  const el = win.document.createElement('div');
  el.setAttribute(attr, 'true');
  win.document.body.appendChild(el);
  return { el, dispose: () => el.parentNode?.removeChild(el) };
};

/**
 * A `fit-content` box the content is mounted into, so its size is the content's natural size.
 * Measuring `contentEl` directly fails for block elements (they stretch to the viewport width),
 * and measuring `<body>` is circular: the body fills the window, so each resize grows it.
 */
export const createFitContentWrapper = (win: Window): { el: HTMLElement; dispose: () => void } =>
  createBodyWrapper(win, 'data-pip-fit-content');

/**
 * A flex-filling container mounted below the drag header in fluid Electron popups so
 * full-height scrollable panels (`h-full`, `flex-1`, `overflow-y-auto`) size against the
 * remaining viewport height without overlapping the drag bar.
 */
export const createFluidContentWrapper = (win: Window): { el: HTMLElement; dispose: () => void } =>
  createBodyWrapper(win, 'data-pip-fluid-root');

/**
 * Resizes the popup to `target` plus window chrome and the drag header.
 * Loop-free: the target is fit-content (it doesn't depend on window size), changes within
 * RESIZE_TOLERANCE_PX are ignored, and updates are batched to one per animation frame.
 */
export const startElectronAutoSize = (
  win: Window,
  target: HTMLElement,
  opts: { dragHeader: boolean },
): (() => void) => {
  let rafId: number | null = null;
  const headerH = opts.dragHeader ? DRAG_HEADER_HEIGHT_PX : 0;

  const observer = new ResizeObserver((entries) => {
    const entry = entries[entries.length - 1];
    if (!entry) return;
    if (rafId !== null) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      rafId = null;
      if (win.closed) return;
      try {
        const rect = entry.contentRect;
        const chromeW = Math.max(0, win.outerWidth - win.innerWidth);
        const chromeH = Math.max(0, win.outerHeight - win.innerHeight);
        const targetW = Math.ceil(rect.width + chromeW);
        const targetH = Math.ceil(rect.height + chromeH + headerH);
        if (
          Math.abs(targetW - win.outerWidth) > RESIZE_TOLERANCE_PX ||
          Math.abs(targetH - win.outerHeight) > RESIZE_TOLERANCE_PX
        ) {
          win.resizeTo(targetW, targetH);
        }
      } catch {
        // resizeTo can throw or be refused (no user gesture, window gone). Keep the current size.
      }
    });
  });

  observer.observe(target);
  return () => {
    observer.disconnect();
    if (rafId !== null) cancelAnimationFrame(rafId);
  };
};
