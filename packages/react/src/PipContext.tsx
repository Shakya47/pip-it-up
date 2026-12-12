"use client";

import { createContext, useState } from 'react';
import type { PipInstance, PipState, ActivePipTransport } from '@pip-it-up/core';
import { useIsomorphicLayoutEffect } from './useIsomorphicLayoutEffect';

export interface PipContextValue {
  instance: PipInstance;
  state: PipState;
  isInsidePip: boolean;
  transport?: ActivePipTransport;
  /** The active PiP `Window` while open, or `null` when closed/inline. */
  pipWindow: Window | null;
  /** The active PiP `Document` while open, or `null` when closed/inline. */
  pipDocument: Document | null;
  /**
   * Dedicated container attached to `pipWindow.document.body` for UI library portals
   * (Base UI `<Portal container={portalContainer}>`, Radix UI, Floating UI).
   * `undefined` when rendered inline so portals stay mounted in the host document.
   */
  portalContainer: HTMLElement | undefined;
}

export const PipContext = createContext<PipContextValue | null>(null);

/**
 * Creates and cleans up a sibling portal root inside the PiP window's `document.body`
 * while open so popovers, tooltips, and menus stay visible inside the floating window
 * without being clipped by scrollable content containers.
 */
export function usePipPortalRoot(
  pipWindow: Window | null,
  active: boolean
): HTMLElement | undefined {
  const [container, setContainer] = useState<HTMLElement | undefined>(undefined);

  useIsomorphicLayoutEffect(() => {
    if (!active || !pipWindow || !pipWindow.document?.body) {
      setContainer(undefined);
      return;
    }

    const root = pipWindow.document.createElement('div');
    root.setAttribute('data-pip-portal-root', 'true');
    root.style.display = 'contents';
    pipWindow.document.body.appendChild(root);
    setContainer(root);

    return () => {
      root.parentNode?.removeChild(root);
      setContainer(undefined);
    };
  }, [pipWindow, active]);

  return container;
}

/**
 * Resolves the mount target for a React portal inside an open PiP window.
 * When core has created an Electron layout wrapper (`[data-pip-fluid-root]` or
 * `[data-pip-fit-content]`), portals mount inside it so flex-fill and `ResizeObserver`
 * auto-sizing work identically to core `move`/`clone` modes.
 */
export function resolvePipPortalTarget(pipWindow: Window): HTMLElement {
  const doc = pipWindow.document;
  if (typeof doc.querySelector === 'function') {
    const mount = doc.querySelector<HTMLElement>('[data-pip-fluid-root], [data-pip-fit-content]');
    if (mount) return mount;
  }
  return doc.body;
}
