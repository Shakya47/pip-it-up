/**
 * Options for configuring the Electron Picture-in-Picture window handler.
 */
export interface PipItUpElectronOptions {
  /**
   * Stacking level passed to `BrowserWindow.setAlwaysOnTop(true, level)` for each PiP popup.
   * On macOS, defaults to `'screen-saver'` when `visibleOnAllWorkspaces !== false` so the popup
   * appears above full-screen apps and Spaces. Otherwise uses Electron's default (`'floating'`).
   */
  alwaysOnTopLevel?:
    | 'floating'
    | 'torn-off-menu'
    | 'modal-panel'
    | 'main-menu'
    | 'status'
    | 'pop-up-menu'
    | 'screen-saver';
  /** Show the OS window frame. Default false: pip-it-up injects its own drag header. */
  frame?: boolean;
  /**
   * Initial window background color passed to Electron `BrowserWindow` options (e.g. `'#09090b'`).
   * Prevents a brief white flash before opener styles sync when opening dark-mode PiP windows.
   */
  backgroundColor?: string;
  /**
   * Keep the popup visible across macOS Spaces and full-screen windows via
   * `setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })`
   * in `did-create-window` and `type: 'panel'` on macOS.
   * Default `true`.
   */
  visibleOnAllWorkspaces?: boolean;
  /**
   * Create the popup hidden (`show: false`) and reveal it inside `did-create-window` via
   * `showInactive()` after `setVisibleOnAllWorkspaces` and `setAlwaysOnTop` are applied.
   * Prevents macOS from pinning the popup to the opener's Space during a fullscreen Space swipe.
   *
   * Defaults to `true` in `registerPipItUpWindowHandler` (when `webContents.on` is available).
   * In standalone `handlePipItUpWindowOpen`, defaults to `false` unless explicitly passed as `true`
   * so callers without `attachPipItUpWindowHooks` do not strand permanently hidden windows.
   */
  deferShow?: boolean;
  /**
   * Optional fallback handler called by `registerPipItUpWindowHandler` for non-PiP popups.
   * When omitted, preserves Electron's default `{ action: 'allow' }` behavior so host
   * `target="_blank"` or OAuth windows continue working.
   */
  fallback?: (details: WindowOpenDetails) => WindowOpenResult;
}

export interface WindowOpenDetails {
  url: string;
  frameName: string;
  features: string;
}

export interface WindowOpenResult {
  action: 'allow' | 'deny';
  overrideBrowserWindowOptions?: Record<string, unknown>;
}

/**
 * Returns `true` when an Electron `setWindowOpenHandler` invocation is a pip-it-up popup.
 */
export const isPipItUpPopup = (details: WindowOpenDetails): boolean =>
  details.url === 'about:blank' &&
  (Boolean(details.frameName?.startsWith('pip-it-up-')) ||
    Boolean(details.features?.includes('pipitup=true')));

/**
 * Composable Electron `setWindowOpenHandler` helper for apps that already manage their own
 * popup/external-link security policy (e.g. `shell.openExternal` + `{ action: 'deny' }`).
 *
 * Returns a `{ action: 'allow', overrideBrowserWindowOptions }` response for pip-it-up popups,
 * or `null` for all other URLs so your existing handler stays in full control.
 */
export function handlePipItUpWindowOpen(
  details: WindowOpenDetails,
  options: Omit<PipItUpElectronOptions, 'fallback'> = {}
): WindowOpenResult | null {
  if (!isPipItUpPopup(details)) return null;

  const proc = (globalThis as { process?: { platform?: string } }).process;
  const isMac = proc?.platform === 'darwin';
  const allowAllWorkspaces = options.visibleOnAllWorkspaces !== false;

  const overrideBrowserWindowOptions: Record<string, unknown> = {
    alwaysOnTop: true,
    frame: options.frame ?? false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    resizable: true,
    hasShadow: true,
  };

  if (isMac && allowAllWorkspaces) {
    overrideBrowserWindowOptions.type = 'panel';
  }

  if (options.backgroundColor) {
    overrideBrowserWindowOptions.backgroundColor = options.backgroundColor;
  }

  if (options.deferShow === true) {
    overrideBrowserWindowOptions.show = false;
  }

  return {
    action: 'allow',
    overrideBrowserWindowOptions,
  };
}

const hookedWebContents = new WeakMap<
  object,
  Pick<PipItUpElectronOptions, 'alwaysOnTopLevel' | 'visibleOnAllWorkspaces' | 'deferShow'>
>();

/**
 * Attaches `did-create-window` hooks so created pip-it-up Electron popups respect
 * `alwaysOnTopLevel`, remain visible over macOS full-screen Spaces, and (when `deferShow`
 * is enabled) reveal via `showInactive()` only after workspace and always-on-top flags are set.
 */
export function attachPipItUpWindowHooks(
  webContents: any,
  options: Pick<PipItUpElectronOptions, 'alwaysOnTopLevel' | 'visibleOnAllWorkspaces' | 'deferShow'> = {}
): void {
  if (!webContents || typeof webContents.on !== 'function') return;
  const alreadyHooked = hookedWebContents.has(webContents);
  hookedWebContents.set(webContents, {
    alwaysOnTopLevel: options.alwaysOnTopLevel,
    visibleOnAllWorkspaces: options.visibleOnAllWorkspaces,
    deferShow: options.deferShow,
  });
  if (alreadyHooked) return;

  webContents.on('did-create-window', (child: any, details: WindowOpenDetails) => {
    if (!isPipItUpPopup(details)) return;
    const latest = hookedWebContents.get(webContents);
    const proc = (globalThis as { process?: { platform?: string } }).process;
    const isMac = proc?.platform === 'darwin';
    const allowAllWorkspaces = latest?.visibleOnAllWorkspaces !== false;
    const resolvedLevel =
      latest?.alwaysOnTopLevel ?? (isMac && allowAllWorkspaces ? 'screen-saver' : undefined);

    try {
      if (allowAllWorkspaces) {
        child.setVisibleOnAllWorkspaces?.(true, {
          visibleOnFullScreen: true,
          skipTransformProcessType: true,
        });
      }
      if (resolvedLevel) {
        child.setAlwaysOnTop?.(true, resolvedLevel);
      }
      if (latest?.deferShow !== false) {
        if (typeof child.showInactive === 'function') {
          child.showInactive();
        } else if (typeof child.show === 'function') {
          child.show();
        }
      }
    } catch {
      // Child window access fallback
    }
  });
}

/**
 * Registers window.open handling for pip-it-up in an Electron BrowserWindow's webContents.
 *
 * Resolves Electron issue #39633 by allowing the popup transport window with frameless,
 * always-on-top attributes suitable for Document Picture-in-Picture workflows.
 *
 * If your app already uses `setWindowOpenHandler`, either pass `options.fallback` or call
 * `handlePipItUpWindowOpen(details, options)` inside your existing handler alongside
 * `attachPipItUpWindowHooks(webContents, options)`.
 *
 * @param webContents The webContents instance of the opener BrowserWindow (or typeof WebContents)
 * @param options Configuration options
 */
export function registerPipItUpWindowHandler(
  webContents: any,
  options: PipItUpElectronOptions = {}
): void {
  if (!webContents || typeof webContents.setWindowOpenHandler !== 'function') {
    console.warn('[pip-it-up] registerPipItUpWindowHandler: invalid webContents provided.');
    return;
  }

  const resolvedDeferShow = options.deferShow ?? (typeof webContents.on === 'function');
  const resolvedOptions: PipItUpElectronOptions = {
    ...options,
    deferShow: resolvedDeferShow,
  };

  webContents.setWindowOpenHandler((details: WindowOpenDetails) => {
    const pipResult = handlePipItUpWindowOpen(details, resolvedOptions);
    if (pipResult) return pipResult;

    if (options.fallback) {
      return options.fallback(details);
    }

    // Not a pip-it-up window: leave it to Electron's default behavior so the host app's
    // own popups, OAuth flows and target="_blank" links keep working.
    return { action: 'allow' };
  });

  attachPipItUpWindowHooks(webContents, resolvedOptions);
}
