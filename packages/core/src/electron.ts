/**
 * Options for configuring the Electron Picture-in-Picture window handler.
 */
export interface PipItUpElectronOptions {
  /**
   * Stacking level passed to `BrowserWindow.setAlwaysOnTop(true, level)` for each PiP popup.
   * Default: Electron's default level ('floating'). 'screen-saver' keeps the popup above
   * full-screen apps on macOS.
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
}

/**
 * Registers window.open handling for pip-it-up in an Electron BrowserWindow's webContents.
 *
 * Resolves Electron issue #39633 by allowing the popup transport window with frameless,
 * always-on-top attributes suitable for Document Picture-in-Picture workflows.
 *
 * Note: this replaces any existing `setWindowOpenHandler`. Windows that are not pip-it-up
 * popups are allowed with default options. If the host app needs its own popup policy,
 * apply it before calling this, or wrap the handler.
 *
 * @param webContents The webContents instance of the opener BrowserWindow (or typeof WebContents)
 * @param options Configuration options
 */
interface WindowOpenDetails {
  url: string;
  frameName: string;
  features: string;
}

const isPipItUpPopup = (details: WindowOpenDetails): boolean =>
  details.url === 'about:blank' &&
  (details.frameName?.startsWith('pip-it-up-') || details.features?.includes('pipitup=true'));

export function registerPipItUpWindowHandler(
  webContents: any,
  options: PipItUpElectronOptions = {}
): void {
  if (!webContents || typeof webContents.setWindowOpenHandler !== 'function') {
    console.warn('[pip-it-up] registerPipItUpWindowHandler: invalid webContents provided.');
    return;
  }

  webContents.setWindowOpenHandler((details: WindowOpenDetails) => {
    if (isPipItUpPopup(details)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          alwaysOnTop: true,
          frame: options.frame ?? false,
          minimizable: false,
          maximizable: false,
          fullscreenable: false,
          skipTaskbar: true,
          resizable: true,
          hasShadow: true,
        },
      };
    }
    // Not a pip-it-up window: leave it to Electron's default behavior so the host app's
    // own popups, OAuth flows and target="_blank" links keep working.
    return { action: 'allow' };
  });

  if (options.alwaysOnTopLevel && typeof webContents.on === 'function') {
    webContents.on('did-create-window', (child: any, details: WindowOpenDetails) => {
      if (!isPipItUpPopup(details)) return;
      try {
        child.setAlwaysOnTop(true, options.alwaysOnTopLevel);
      } catch {}
    });
  }
}
