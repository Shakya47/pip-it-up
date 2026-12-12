/**
 * Bridges real keystrokes from the PiP window to the opener.
 *
 * Security: only forward user-initiated keystrokes. Synthetic events created via
 * dispatchEvent() have isTrusted === false and are ignored, which eliminates spoofed
 * keystroke escalation from any script running in the PiP window.
 *
 * ECHO-LOOP INVARIANT (load-bearing, must survive refactors): the clone this function
 * dispatches on the opener has isTrusted === false by construction. If a future change ever
 * bridges opener -> PiP as well, the isTrusted guard makes an infinite echo impossible.
 * Removing the guard would therefore introduce both a spoofing vector AND an event storm.
 *
 * Dispatch target: dispatches on `openerWindow.document.body` (falling back to
 * `openerWindow.document` or `openerWindow`) with `bubbles: true` so listeners registered on
 * `document.body`, `document` (e.g. `hotkeys-js`, `tinykeys`, `mousetrap`), AND `window` all
 * receive the forwarded keystroke via standard DOM bubbling.
 *
 * Privacy: see PipOptions.forwardKeyboardEvents. Every forwarded keystroke is observable by
 * any opener-side listener.
 */
const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

const isEditableTarget = (target: EventTarget | null): boolean => {
  if (!target || typeof target !== 'object') return false;
  const el = target as { tagName?: string; isContentEditable?: boolean };
  return (
    Boolean(el.isContentEditable) ||
    (typeof el.tagName === 'string' && EDITABLE_TAGS.has(el.tagName.toUpperCase()))
  );
};

export const startKeyboardBridge = (
  pipWindow: Window,
  openerWindow: Window = window,
  signal?: AbortSignal,
) => {
  const handleKey = (e: KeyboardEvent) => {
    if (!e.isTrusted || e.defaultPrevented) return;
    const primaryTarget = (typeof e.composedPath === 'function' ? e.composedPath()[0] : null) ?? e.target;
    if (isEditableTarget(primaryTarget) && !e.metaKey && !e.ctrlKey && !e.altKey && e.key !== 'Escape') {
      return;
    }

    const init: KeyboardEventInit = {
      key: e.key,
      code: e.code,
      location: e.location,
      ctrlKey: e.ctrlKey,
      shiftKey: e.shiftKey,
      altKey: e.altKey,
      metaKey: e.metaKey,
      repeat: e.repeat,
      isComposing: e.isComposing,
      bubbles: true,
      cancelable: true,
      composed: true,
    };

    const cloneEvent = new KeyboardEvent(e.type, init);
    Object.defineProperties(cloneEvent, {
      keyCode: { get: () => e.keyCode },
      charCode: { get: () => e.charCode },
      which: { get: () => e.which },
      pipItUpBridged: { value: true, enumerable: false, writable: false, configurable: false },
    });

    const target: EventTarget =
      openerWindow.document?.body || openerWindow.document || openerWindow;
    const canceled = !target.dispatchEvent(cloneEvent);
    if (canceled) {
      e.preventDefault();
    }
  };

  const signalOptions = signal ? [{ signal }] : [];
  pipWindow.addEventListener('keydown', handleKey, ...signalOptions);
  pipWindow.addEventListener('keyup', handleKey, ...signalOptions);

  return () => {
    pipWindow.removeEventListener('keydown', handleKey);
    pipWindow.removeEventListener('keyup', handleKey);
  };
};
