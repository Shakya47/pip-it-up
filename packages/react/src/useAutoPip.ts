"use client";

import { useEffect, useRef } from 'react';
import { createAutoPip, isElectron } from '@pip-it-up/core';
import type { AutoPipOptions, AutoPipResult } from '@pip-it-up/core';
import { useIsomorphicLayoutEffect } from './useIsomorphicLayoutEffect';

export interface UseAutoPipOptions extends AutoPipOptions {
  /**
   * Set `false` to suspend without unmounting — useful for a user-facing toggle. Omit it and
   * auto-PiP is simply always on. Default `true`.
   */
  enabled?: boolean;
  /**
   * In Electron desktop applications, trigger PiP automatically when the app window loses focus (e.g. Cmd+Tab).
   */
  autoOpenOnWindowBlur?: boolean;
}

/**
 * Enters Picture-in-Picture automatically when the tab is hidden.
 *
 * Pass whatever should open — `enter` from `useVideoPip` for a bare `<video>`, or
 * `instance.open` from `usePipContext` for a whole component. This hook owns *when* to attempt;
 * the caller owns *what* opens.
 *
 * ```tsx
 * const { enter } = useVideoPip(videoRef);
 * useAutoPip(enter, { when: () => !videoRef.current?.paused });
 * ```
 *
 * See `createAutoPip` in `@pip-it-up/core` for why an attempt can be rejected and what
 * `onResult` reports.
 */
export function useAutoPip(
  enter: () => unknown | Promise<unknown>,
  options: UseAutoPipOptions = {}
): void {
  const {
    enabled = true,
    mediaSession = false,
    autoOpenOnWindowBlur = false,
    when,
    onResult,
    signal,
  } = options;

  // Callers pass inline arrows, whose identity changes every render. Reading them through a ref
  // keeps the listener attached across renders instead of detaching and reattaching on each one,
  // while still calling the newest version. Writing the ref in an effect rather than during
  // render keeps the render phase pure.
  const latest = useRef<{
    enter: () => unknown | Promise<unknown>;
    when?: () => boolean;
    onResult?: (result: AutoPipResult) => void;
  }>({ enter, when, onResult });

  useIsomorphicLayoutEffect(() => {
    latest.current = { enter, when, onResult };
  });

  useEffect(() => {
    if (!enabled) return;
    return createAutoPip(() => latest.current.enter(), {
      when: () => latest.current.when?.() ?? true,
      onResult: (result) => latest.current.onResult?.(result),
      mediaSession,
      // Accepted by the options type (AutoPipOptions) and ignored until now: aborting it stops
      // auto-PiP the same way it does for core's createAutoPip.
      signal,
    });
  }, [enabled, mediaSession, signal]);

  useEffect(() => {
    if (!enabled || !autoOpenOnWindowBlur || typeof window === 'undefined' || !isElectron()) {
      return;
    }
    if (signal?.aborted) return;

    // Opening the popup itself blurs the opener window. Without this guard that second blur
    // would start another attempt while the first is still resolving.
    let inFlight = false;

    const handleWindowBlur = () => {
      if (inFlight) return;
      const allowed = latest.current.when ? latest.current.when() : true;
      if (!allowed) return;
      inFlight = true;
      let attempt: unknown;
      try {
        attempt = latest.current.enter();
      } catch {
        inFlight = false;
        return;
      }
      Promise.resolve(attempt)
        .catch(() => {})
        .finally(() => {
          inFlight = false;
        });
    };

    window.addEventListener('blur', handleWindowBlur, signal ? { signal } : undefined);
    return () => {
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [enabled, autoOpenOnWindowBlur, signal]);
}
