"use client";

import React, {
  forwardRef,
  useEffect,
  useRef,
  useState,
  useCallback,
  useSyncExternalStore,
  ElementType,
  ReactNode,
  useImperativeHandle,
} from 'react';
import { useIsomorphicLayoutEffect } from './useIsomorphicLayoutEffect';
import { useElementSync } from './useElementSync';
import {
  createPip,
  registerPip,
  unregisterPip,
  detectInheritedTheme,
  isFluidPipLayout,
  syncShadowAdoptedStyleSheets,
} from '@pip-it-up/core';
import type { PipOptions, PipInstance, PipState } from '@pip-it-up/core';
import { PipContext, usePipPortalRoot, resolvePipPortalTarget } from './PipContext';
import { SwitchingPortal } from './SwitchingPortal';
import { getGarage, moveHost } from './garage';
import { setErrorHandledProbe, isOpenAborted } from './errors';
import { useSyncPipOptions } from './useSyncPipOptions';

export interface PipWrapperProps extends Omit<PipOptions, 'mode'> {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  as?: ElementType;
  /**
   * Element type for the origin container. Defaults to 'div'.
   * If a custom component is supplied, it must forward its ref (`React.forwardRef`)
   * to receive the origin DOM node.
   */
  originAs?: ElementType;
  /** Optional className applied to the inner content wrapper (`<Component>`). */
  className?: string;
  /** Optional inline styles applied to the inner content wrapper (`<Component>`). */
  style?: React.CSSProperties;
  /** Optional className applied to the outer origin container (`<OriginComponent>`). */
  originClassName?: string;
  /**
   * Optional inline styles applied to the outer origin container (`<OriginComponent>`).
   * Preserves `position: 'relative'` unless explicitly overridden.
   */
  originStyle?: React.CSSProperties;
  children?: ReactNode;
  placeholder?: ReactNode;
  placeholderClassName?: string;
}

const DOCKED_FLUID_FLEX_STYLE: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
  minWidth: 0,
  flex: '1 1 0%',
};

// No transport on the server: nothing can open there, so claiming one would be wrong.
const emptyServerState: PipState = { isOpen: false, isSupported: false, pipWindow: null };
const getServerState = () => emptyServerState;

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), details, [tabindex]:not([tabindex="-1"])';

const SR_ONLY_STYLE: React.CSSProperties = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  overflow: 'hidden',
  clip: 'rect(0,0,0,0)',
  whiteSpace: 'nowrap',
  border: '0',
};

/**
 * The element core measures to auto-size the window (no width/height given): the wrapped content's
 * own box when it is a single element, like PipProvider's `resolveContentEl`. PipWrapper's own
 * `<Component>` is a block box as wide as the page column, so measuring it sized every window to
 * the column instead of the content. Several top-level children keep the wrapper (their union).
 */
const measurableContent = (el: HTMLElement | null): HTMLElement | undefined => {
  if (!el) return undefined;
  const only = el.childElementCount === 1 ? el.firstElementChild : null;
  if (!(only instanceof HTMLElement)) return el;
  // Text beside the element (`Status: <b>ok</b>`) is part of the content: measure the wrapper.
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) return el;
  }
  return only;
};

/** Focus the first focusable descendant, or the container itself as a fallback. */
const focusFirstOrContainer = (el: HTMLElement) => {
  const firstFocusable = el.querySelector(FOCUSABLE_SELECTOR) as HTMLElement | null;
  if (firstFocusable) {
    firstFocusable.focus();
  } else {
    if (el.tabIndex === -1 || el.tabIndex === undefined) {
      el.tabIndex = -1;
    }
    el.focus();
  }
};

/**
 * A React wrapper for the Document Picture-in-Picture API.
 * Uses an immortal SwitchingPortal internally to migrate DOM nodes while keeping
 * the React component tree and state intact without remounting.
 */
export const PipWrapper = forwardRef<HTMLElement, PipWrapperProps>((props, ref) => {
  const {
    open: controlledOpen,
    defaultOpen = false,
    onOpenChange,
    as: Component = 'div',
    originAs: OriginComponent = 'div',
    className,
    style,
    originClassName,
    originStyle,
    children,
    placeholder,
    placeholderClassName,
    ...coreOptions
  } = props;

  const contentRef = useRef<HTMLElement>(null);
  const [originEl, setOriginEl] = useState<HTMLElement | null>(null);
  const setOriginNode = useCallback((node: HTMLElement | null): void => {
    setOriginEl(node);
  }, []);

  useImperativeHandle(ref, () => originEl as HTMLElement, [originEl]);

  const originElRef = useRef<HTMLElement | null>(null);
  useIsomorphicLayoutEffect(() => {
    originElRef.current = originEl;
  }, [originEl]);

  const instanceRef = useRef<PipInstance | null>(null);

  if (!instanceRef.current) {
    // The React wrapper always uses 'portal' mode at the core level because
    // React handles DOM movement via its own portal system.
    instanceRef.current = createPip({ ...coreOptions, mode: 'portal' });
  }

  const instance = instanceRef.current!;

  // MAINTENANCE_GUIDE §3: PipWrapper always renders through a portal (the same DOM node moves).
  // `mode` isn't in PipWrapperProps, but a JS caller can still pass it; say it's ignored.
  const requestedMode = (coreOptions as { mode?: string }).mode;
  useEffect(() => {
    if (requestedMode && requestedMode !== 'portal') {
      console.warn(
        `[PipWrapper] mode="${requestedMode}" is not supported and is ignored: <PipWrapper> always uses portal mode (the same DOM node moves). Use createPip() from @pip-it-up/core for clone mode.`
      );
    }
  }, [requestedMode]);

  // Register the content with core (MAINTENANCE_GUIDE §4, §8). useElementSync re-runs this after
  // every commit and whenever the content's DOM changes (a later <video>, a sibling <PipTrigger>
  // that renders once mounted), so what core measures and counts toward isSupported stays current.
  const resyncElements = useElementSync(
    () => contentRef.current,
    () => {
      instance.setDefaultElements({
        contentEl: measurableContent(contentRef.current),
        originEl: originEl || undefined,
      });
    }
  );

  const shuttleRef = useRef<HTMLDivElement | null>(null);
  const handleShuttleReady = useCallback((shuttle: HTMLDivElement | null) => {
    if (shuttle) {
      shuttleRef.current = shuttle;
      // The children first render once the shuttle exists (after hydration, not in the hydration
      // pass). Today the origin ref's state update re-renders this component in that same commit,
      // but don't depend on it: register the content as soon as the shuttle is ready.
      resyncElements();
    }
  }, [resyncElements]);

  useEffect(() => instance.registerTeardown(() => {
    const shuttle = shuttleRef.current;
    if (!shuttle) return;
    moveHost(shuttle, originElRef.current ?? getGarage());
  }), [instance]);

  useEffect(() => {
    if (coreOptions.id) {
      registerPip(coreOptions.id, instance);
      return () => {
        unregisterPip(coreOptions.id!, instance);
      };
    }
  }, [coreOptions.id, instance]);

  // Teardown is DEFERRED by one macrotask and cancelled if this component mounts again before
  // it fires.
  //
  // React Strict Mode simulates an unmount by re-running effects (mount -> unmount -> mount)
  // WITHOUT re-rendering. The instance is created in the render body via `if (!instanceRef.current)`
  // and that ref survives the simulated unmount, so a cleanup that destroyed synchronously left
  // the remounted component holding a TERMINAL instance: `destroy()` sets `destroyed`, and
  // `open()` then refuses with ERR_DESTROYED. Every <PipWrapper> in a Strict Mode tree became
  // permanently unable to open.
  //
  // MAINTENANCE_GUIDE Section 2 says to keep the instance in a ref and destroy it in cleanup.
  // That rule predates `destroy()` becoming terminal (CORE-105); deferring restores it, because
  // a real unmount is not followed by a mount and so still tears down on the next macrotask.
  const mountedRef = useRef(false);
  const teardownTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    if (teardownTimerRef.current !== null) {
      clearTimeout(teardownTimerRef.current);
      teardownTimerRef.current = null;
    }

    return () => {
      mountedRef.current = false;
      if (teardownTimerRef.current !== null) clearTimeout(teardownTimerRef.current);
      teardownTimerRef.current = setTimeout(() => {
        teardownTimerRef.current = null;
        if (mountedRef.current) return; // remounted (Strict Mode): keep the instance alive
        instanceRef.current?.destroy();
        shuttleRef.current?.remove(); // leak vector L8: the shuttle is owned here
      }, 0);
    };
  }, []);

  const state = useSyncExternalStore(
    instance.subscribe,
    instance.getState,
    getServerState
  );

  // Sync option changes to the core instance via a shared helper covering all mutable PipOptions.
  useSyncPipOptions(instance, coreOptions);

  // open() rejects on failure even when onError is set (core); the effects below read this so they
  // don't log a second report of a failure the app already handles.
  const onErrorRef = useRef(coreOptions.onError);
  onErrorRef.current = coreOptions.onError;
  // ...and so does <PipTrigger> (colocated or by pipId).
  useEffect(() => setErrorHandledProbe(instance, () => !!onErrorRef.current), [instance]);

  const isControlled = controlledOpen !== undefined;
  const prevOpenRef = useRef(state.isOpen);

  useEffect(() => {
    if (state.isOpen !== prevOpenRef.current) {
      if (onOpenChange) {
        onOpenChange(state.isOpen);
      }
      prevOpenRef.current = state.isOpen;
    }
  }, [state.isOpen, onOpenChange]);

  const prevControlledOpenRef = useRef(false);
  useEffect(() => {
    if (isControlled) {
      const changedToOpen = controlledOpen && !prevControlledOpenRef.current;
      const changedToClosed = !controlledOpen && prevControlledOpenRef.current;

      if (changedToOpen && !state.isOpen) {
        if (contentRef.current) {
          // After REACT-305, contentRef.current is the same element in either document.
          // Only width/height may be used (document-independent); top/left are relative
          // to whichever document currently owns the node.
          const rect = contentRef.current.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            lastSizeRef.current = { width: rect.width, height: rect.height };
          }
        }
        instance.open().catch((err) => {
          // core already reported it to onError; an open cancelled by close() while pending
          // (ERR_OPEN_ABORTED) isn't a failure
          if (onErrorRef.current || isOpenAborted(err)) return;
          if (err.name === 'NotAllowedError') {
            console.warn('[PipWrapper] PiP window opening blocked: requires user activation.');
          } else {
            console.error('[PipWrapper] Failed to open PiP window', err);
          }
        });
      } else if (changedToClosed) {
        // Unconditional: an open() still pending (state.isOpen not yet true) must be cancelled
        // too, or the window arrives despite open={false}. Core rejects that open with
        // ERR_OPEN_ABORTED, which the catch above ignores; with nothing open it is a no-op.
        instance.close();
      }

      prevControlledOpenRef.current = controlledOpen;
    }
  }, [controlledOpen, isControlled, state.isOpen, instance]);

  const defaultOpenHandled = useRef(false);
  useEffect(() => {
    if (!isControlled && defaultOpen && !defaultOpenHandled.current) {
      defaultOpenHandled.current = true;
      instance.open().catch((err) => {
        if (onErrorRef.current || isOpenAborted(err)) return; // see the controlled-open catch above
        if (err.name === 'NotAllowedError') {
          console.warn('[PipWrapper] PiP window defaultOpen blocked: requires user activation.');
        } else {
          console.error('[PipWrapper] Failed to open PiP window via defaultOpen', err);
        }
      });
    }
  }, [defaultOpen, isControlled, instance]);

  const [liveMessage, setLiveMessage] = React.useState('');
  const prevIsOpenForMessageRef = useRef(state.isOpen);

  useEffect(() => {
    if (state.isOpen) {
      setLiveMessage('Content moved to Picture-in-Picture window');
    } else if (prevIsOpenForMessageRef.current) {
      setLiveMessage('Content restored to main window');
    }
    prevIsOpenForMessageRef.current = state.isOpen;
  }, [state.isOpen]);

  useEffect(() => {
    if (state.isOpen && state.pipWindow && contentRef.current) {
      if (typeof state.pipWindow.focus === 'function') {
        state.pipWindow.focus();
      }
      focusFirstOrContainer(contentRef.current);
    }
  }, [state.isOpen, state.pipWindow]);

  useEffect(() => {
    if (prevIsOpenRef.current && !state.isOpen) {
      const timer = setTimeout(() => {
        const activeEl = document.activeElement;
        if (!activeEl || activeEl === document.body) {
          if (contentRef.current) {
            focusFirstOrContainer(contentRef.current);
          }
        }
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [state.isOpen]);

  const defaultPlaceholder = (
    <div
      style={{
        padding: '12px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'transparent',
        border: '1px dashed color-mix(in srgb, currentColor 30%, #ccc)',
        borderRadius: 'inherit',
        width: '100%',
        height: '100%',
        boxSizing: 'border-box',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          marginBottom: '4px',
          fontSize: '0.875rem',
          fontWeight: 500,
          opacity: 0.6,
          textAlign: 'center',
        }}
      >
        📺 In PiP
      </div>
      <button
        onClick={() => instance.close()}
        aria-label="Restore content from Picture-in-Picture"
        style={{
          fontSize: '0.75rem',
          padding: '4px 8px',
          cursor: 'pointer',
          borderRadius: '4px',
          border: '1px solid currentColor',
          background: 'transparent',
          opacity: 0.6,
        }}
      >
        Restore
      </button>
    </div>
  );

  const placeholderContent = placeholder !== undefined ? placeholder : defaultPlaceholder;
  const lastSizeRef = useRef({ width: 0, height: 0 });

  useEffect(() => {
    if (!contentRef.current || state.isOpen) return;

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0 && entry.contentRect.height > 0) {
          lastSizeRef.current = {
            width: entry.borderBoxSize?.[0]?.inlineSize ?? entry.contentRect.width,
            height: entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height,
          };
        }
      }
    });

    observer.observe(contentRef.current);
    return () => observer.disconnect();
  }, [state.isOpen]);

  const prevIsOpenRef = useRef(state.isOpen);
  useIsomorphicLayoutEffect(() => {
    if (prevIsOpenRef.current && !state.isOpen && contentRef.current) {
      // After REACT-305, contentRef.current is the same element in either document.
      // Only width/height may be used (document-independent); top/left are relative
      // to whichever document currently owns the node.
      const rect = contentRef.current.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        lastSizeRef.current = { width: rect.width, height: rect.height };
      }
    }
    prevIsOpenRef.current = state.isOpen;
  }, [state.isOpen]);

  useIsomorphicLayoutEffect(() => {
    if (state.isOpen && coreOptions.reserveSpace !== false && originEl) {
      const { width, height } = lastSizeRef.current;
      const origin = originEl;

      if (width > 0 && height > 0) {
        const saved = {
          minWidth: origin.style.minWidth,
          minHeight: origin.style.minHeight,
          width: origin.style.width,
          height: origin.style.height,
          display: origin.style.display,
          verticalAlign: origin.style.verticalAlign,
        };
        origin.style.minWidth = `${width}px`;
        origin.style.minHeight = `${height}px`;
        origin.style.width = `${width}px`;
        origin.style.height = `${height}px`;
        origin.style.display = 'inline-block';
        origin.style.verticalAlign = 'top';

        return () => {
          origin.style.minWidth = saved.minWidth;
          origin.style.minHeight = saved.minHeight;
          origin.style.width = saved.width;
          origin.style.height = saved.height;
          origin.style.display = saved.display;
          origin.style.verticalAlign = saved.verticalAlign;
        };
      }
    }
  }, [state.isOpen, coreOptions.reserveSpace, instance, originEl]);

  const placeholderNode = (
    <div
      key="placeholder"
      className={placeholderClassName}
      style={{
        width: coreOptions.width ? `${coreOptions.width}px` : '100%',
        // reserveSpace={false}: the page may collapse, so the placeholder takes no reserved height.
        height:
          coreOptions.reserveSpace !== false && lastSizeRef.current.height
            ? `${lastSizeRef.current.height}px`
            : 'auto',
        display: 'inline-block',
        verticalAlign: 'top',
        boxSizing: 'border-box',
      }}
    >
      {placeholderContent}
    </div>
  );

  // Client-only (layout effect, never in render output) so SSR markup has no data-pip-* and
  // hydration can't mismatch. Core owns data-pip-state transitions (it alone knows 'opening');
  // this only seeds the attributes when a new origin node mounts, before core has touched it.
  useIsomorphicLayoutEffect(() => {
    if (!originEl) return;
    const current = instance.getState();
    if (!originEl.hasAttribute('data-pip-state')) {
      originEl.setAttribute('data-pip-state', current.isOpen ? 'open' : 'closed');
    }
    if (current.transport) originEl.setAttribute('data-pip-transport', current.transport);
    originEl.setAttribute('data-pip-anchor-id', instance.id);
    try {
      originEl.setAttribute('data-pip-theme', detectInheritedTheme(originEl.ownerDocument));
    } catch {
      // Owner document access fallback
    }
  }, [originEl, instance]);

  const pipWindow = state.isOpen ? state.pipWindow : null;
  const pipDocument = pipWindow?.document ?? null;
  const portalContainer = usePipPortalRoot(pipWindow, state.isOpen);

  // SwitchingPortal's child layout effect moves the shuttle into pipWindow.document first;
  // this parent layout effect then migrates any open ShadowRoot adoptedStyleSheets into the
  // PiP realm and restores the original opener sheets after teardown moves the shuttle back.
  useIsomorphicLayoutEffect(() => {
    if (!state.isOpen || !pipWindow || !contentRef.current) return;
    const restore = syncShadowAdoptedStyleSheets(contentRef.current, pipWindow);
    return () => {
      restore();
    };
  }, [state.isOpen, pipWindow]);

  const isExplicitFluid = coreOptions.layout === 'fluid';
  const isFluidInPip =
    state.isOpen &&
    !coreOptions.centerInPip &&
    isFluidPipLayout(coreOptions);

  const baseContentStyle: React.CSSProperties | undefined = isFluidInPip
    ? {
        flex: '1 1 0%',
        minHeight: 0,
        width: '100%',
        height: '100%',
        overflow: 'auto',
        display: 'flex',
        flexDirection: 'column',
      }
    : isExplicitFluid
      ? DOCKED_FLUID_FLEX_STYLE
      : undefined;

  const resolvedContentStyle: React.CSSProperties | undefined =
    baseContentStyle || style
      ? { ...baseContentStyle, ...style }
      : undefined;

  const resolvedOriginStyle: React.CSSProperties = {
    position: 'relative',
    ...(isExplicitFluid ? DOCKED_FLUID_FLEX_STYLE : undefined),
    ...originStyle,
  };

  return (
    <PipContext.Provider
      value={{
        instance,
        state,
        isInsidePip: false,
        transport: state.transport,
        pipWindow,
        pipDocument,
        portalContainer: undefined,
      }}
    >
      <div aria-live="polite" aria-atomic="true" style={SR_ONLY_STYLE}>
        {liveMessage}
      </div>
      <OriginComponent ref={setOriginNode} className={originClassName} style={resolvedOriginStyle}>
        {state.isOpen && state.pipWindow ? placeholderNode : null}
        <SwitchingPortal
          id={instance.id}
          target={state.isOpen && state.pipWindow ? resolvePipPortalTarget(state.pipWindow) : originEl}
          onShuttleReady={handleShuttleReady}
        >
          <PipContext.Provider
            value={{
              instance,
              state,
              isInsidePip: state.isOpen,
              transport: state.transport,
              pipWindow,
              pipDocument,
              portalContainer,
            }}
          >
            <Component ref={contentRef} className={className} style={resolvedContentStyle}>{children}</Component>
          </PipContext.Provider>
        </SwitchingPortal>
      </OriginComponent>
    </PipContext.Provider>
  );
});

PipWrapper.displayName = 'PipWrapper';
