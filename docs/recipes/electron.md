# Electron Integration

Electron's built-in Document Picture-in-Picture window opens blank ([electron/electron#39633](https://github.com/electron/electron/issues/39633)). With `transport: 'auto'` (the default), `pip-it-up` detects Electron and uses an `about:blank` floating popup (`electron-window`) with live style/font syncing, a frameless drag header, and zero-remount DOM teleporting.

## 1. Main process (`@pip-it-up/core/electron`)

Register the handler once on your `BrowserWindow`'s `webContents`:

```ts
import { registerPipItUpWindowHandler } from '@pip-it-up/core/electron';

registerPipItUpWindowHandler(mainWindow.webContents, {
  backgroundColor: '#09090b', // optional: avoids white flash in dark-mode apps
});
```

On macOS, `pip-it-up` automatically creates the popup with `type: 'panel'` and calls `setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })` and `setAlwaysOnTop(true, 'screen-saver')` before revealing the window via `showInactive()`. That keeps the PiP window floating above native macOS full-screen apps (like full-screen Chrome) without triggering Space jumps or Dock flicker.

### Composing with an existing `setWindowOpenHandler`

If your Electron app already manages `setWindowOpenHandler` (for example, opening external links via `shell.openExternal` and denying unknown popups), compose the two helpers instead:

```ts
import {
  attachPipItUpWindowHooks,
  handlePipItUpWindowOpen,
  isPipItUpPopup,
} from '@pip-it-up/core/electron';

const pipElectronOpts = {
  backgroundColor: '#09090b',
  deferShow: true,
};

attachPipItUpWindowHooks(mainWindow.webContents, pipElectronOpts);

mainWindow.webContents.setWindowOpenHandler((details) => {
  const pipResult = handlePipItUpWindowOpen(details, pipElectronOpts);
  if (pipResult) return pipResult;
  // ...your existing external link / popup policy
  return { action: 'deny' };
});
```

If you also attach your own `did-create-window` listener, check `isPipItUpPopup(details)` so you can disable background throttling on the opener while a PiP popup is open or skip non-PiP window setup.

## 2. Renderer (`@pip-it-up/react`)

Wrap any panel directly in `<PipWrapper>`:

```tsx
import { PipWrapper, usePipContext } from '@pip-it-up/react';

export function FloatingPanel({ children }: { children: React.ReactNode }) {
  return (
    <PipWrapper
      id="agent-chat"
      layout="fluid"
      matchOriginSize
      copyStyles="sync"
      originClassName="h-full w-full"
      className="h-full w-full"
      electron={{ dragHeader: true, dragHeaderTitle: 'Agent Chat' }}
    >
      {children}
    </PipWrapper>
  );
}
```

### Portals (Radix UI / Base UI / Floating UI)

Pass `portalContainer` from `usePipContext()` to your UI library's portal provider so dropdowns, popovers, and tooltips render inside the floating Electron window instead of the main window:

```tsx
const { portalContainer } = usePipContext();

<Popover.Portal container={portalContainer}>
  ...
</Popover.Portal>
```
