import { useEffect } from 'react';
import type { PipInstance, PipOptions } from '@pip-it-up/core';

/**
 * Syncs mutable `PipOptions` props to a core `PipInstance`.
 * Centralized so `PipWrapper` and `usePip` share a single source of truth for all option deps.
 */
export function useSyncPipOptions(
  instance: PipInstance,
  options: Omit<PipOptions, 'id' | 'mode'> & { mode?: PipOptions['mode'] }
): void {
  useEffect(() => {
    instance.updateOptions(options);
  }, [
    instance,
    options.width,
    options.height,
    options.matchOriginSize,
    options.maxScreenRatio,
    options.layout,
    options.transport,
    options.electron?.dragHeader,
    options.electron?.dragHeaderTitle,
    options.electron?.autoSize,
    options.preferInitialWindowPlacement,
    options.disallowReturnToOpener,
    options.fixedSize,
    options.copyStyles,
    options.syncDesignTokens,
    options.fallback,
    options.fallbackUrl,
    options.forceFallback,
    options.disableVideoPip,
    options.reserveSpace,
    options.centerInPip,
    options.pipBodyStyles,
    options.forwardKeyboardEvents,
    options.forwardPointerEvents,
    options.restoreScroll,
    options.restoreFocus,
    options.onBeforeOpen,
    options.onOpen,
    options.onPipWindowReady,
    options.onClose,
    options.onError,
  ]);
}
