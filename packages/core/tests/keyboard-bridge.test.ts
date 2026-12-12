import { describe, it, expect, vi } from 'vitest';
import { startKeyboardBridge } from '../src/keyboard-bridge';
import { createPip } from '../src/createPip';

/**
 * Helper: creates a plain object that satisfies the KeyboardEvent interface
 * with a controllable `isTrusted` value.
 */
function createFakeKeyboardEvent(
  type: string,
  opts: KeyboardEventInit & { isTrusted?: boolean } = {}
): KeyboardEvent {
  return {
    type,
    key: opts.key ?? '',
    code: opts.code ?? '',
    location: opts.location ?? 0,
    ctrlKey: opts.ctrlKey ?? false,
    shiftKey: opts.shiftKey ?? false,
    altKey: opts.altKey ?? false,
    metaKey: opts.metaKey ?? false,
    repeat: opts.repeat ?? false,
    isComposing: opts.isComposing ?? false,
    bubbles: opts.bubbles ?? false,
    cancelable: opts.cancelable ?? false,
    composed: opts.composed ?? false,
    isTrusted: opts.isTrusted ?? false,
    keyCode: 0,
    charCode: 0,
    which: 0,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
    stopImmediatePropagation: vi.fn(),
  } as unknown as KeyboardEvent;
}

describe('keyboard-bridge', () => {
  it('dispatches bubbling event on opener document.body so body, document (hotkeys-js), and window listeners all receive it', () => {
    const pipWin: any = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };

    const bodySpy = vi.fn();
    const docSpy = vi.fn();
    const winSpy = vi.fn();
    document.body.addEventListener('keydown', bodySpy);
    document.addEventListener('keydown', docSpy);
    window.addEventListener('keydown', winSpy);

    const cleanup = startKeyboardBridge(pipWin, window);
    expect(pipWin.addEventListener).toHaveBeenCalledWith('keydown', expect.any(Function));

    const handler = pipWin.addEventListener.mock.calls[0][1];
    const eventToDispatch = createFakeKeyboardEvent('keydown', {
      key: 'Escape',
      isTrusted: true,
    });
    (eventToDispatch as any).keyCode = 27;
    (eventToDispatch as any).charCode = 0;
    (eventToDispatch as any).which = 27;

    try {
      handler(eventToDispatch);

      expect(bodySpy).toHaveBeenCalledTimes(1);
      expect(docSpy).toHaveBeenCalledTimes(1);
      expect(winSpy).toHaveBeenCalledTimes(1);

      const dispatchedEvent = docSpy.mock.calls[0][0] as KeyboardEvent & { pipItUpBridged?: boolean };
      expect(dispatchedEvent.key).toBe('Escape');
      expect(dispatchedEvent.keyCode).toBe(27);
      expect(dispatchedEvent.charCode).toBe(0);
      expect(dispatchedEvent.which).toBe(27);
      expect(dispatchedEvent.pipItUpBridged).toBe(true);
    } finally {
      document.body.removeEventListener('keydown', bodySpy);
      document.removeEventListener('keydown', docSpy);
      window.removeEventListener('keydown', winSpy);
      cleanup();
    }
  });

  it('calls preventDefault on PiP event when opener document or window listener cancels it', () => {
    const pipWin: any = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };

    const cancelOnDoc = (e: KeyboardEvent) => e.preventDefault();
    document.addEventListener('keydown', cancelOnDoc);

    const cleanup = startKeyboardBridge(pipWin, window);
    const handler = pipWin.addEventListener.mock.calls[0][1];

    const pipEvent = createFakeKeyboardEvent('keydown', {
      key: 'Escape',
      cancelable: true,
      isTrusted: true,
    });

    try {
      handler(pipEvent);
      expect(pipEvent.preventDefault).toHaveBeenCalled();
    } finally {
      document.removeEventListener('keydown', cancelOnDoc);
      cleanup();
    }
  });

  it('falls back to openerWindow.dispatchEvent when document is absent', () => {
    const pipWin: any = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    const openerWin: any = {
      dispatchEvent: vi.fn(() => true),
    };

    const cleanup = startKeyboardBridge(pipWin, openerWin);
    const handler = pipWin.addEventListener.mock.calls[0][1];

    handler(createFakeKeyboardEvent('keydown', { key: 'k', metaKey: true, isTrusted: true }));
    expect(openerWin.dispatchEvent).toHaveBeenCalledTimes(1);
    cleanup();
  });

  describe('isTrusted security filter', () => {
    it('should NOT forward synthetic (untrusted) keyboard events from PiP window', () => {
      const pipWin: any = {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      };

      const docSpy = vi.fn();
      document.addEventListener('keydown', docSpy);

      const cleanup = startKeyboardBridge(pipWin, window);
      const handler = pipWin.addEventListener.mock.calls[0][1];

      const syntheticEvent = createFakeKeyboardEvent('keydown', {
        key: 'Enter',
        ctrlKey: true,
        bubbles: true,
        isTrusted: false,
      });

      try {
        handler(syntheticEvent);
        expect(docSpy).not.toHaveBeenCalled();
      } finally {
        document.removeEventListener('keydown', docSpy);
        cleanup();
      }
    });

    it('should forward trusted (real user) keyboard events from PiP window', () => {
      const pipWin: any = {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      };

      const docSpy = vi.fn();
      document.addEventListener('keydown', docSpy);

      const cleanup = startKeyboardBridge(pipWin, window);
      const handler = pipWin.addEventListener.mock.calls[0][1];

      const trustedEvent = createFakeKeyboardEvent('keydown', {
        key: 'Enter',
        ctrlKey: true,
        bubbles: true,
        isTrusted: true,
      });

      try {
        handler(trustedEvent);
        expect(docSpy).toHaveBeenCalledTimes(1);
        const forwarded = docSpy.mock.calls[0][0] as KeyboardEvent;
        expect(forwarded.key).toBe('Enter');
        expect(forwarded.ctrlKey).toBe(true);
        expect(forwarded.isTrusted).toBe(false);
      } finally {
        document.removeEventListener('keydown', docSpy);
        cleanup();
      }
    });

    it('the isTrusted guard runs before any allocation', () => {
      const pipWin: any = {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      };

      const kbSpy = vi.spyOn(global, 'KeyboardEvent');

      try {
        startKeyboardBridge(pipWin, window);
        const handler = pipWin.addEventListener.mock.calls[0][1];

        const untrustedEvent = createFakeKeyboardEvent('keydown', {
          key: 'x',
          isTrusted: false,
        });

        handler(untrustedEvent);

        expect(kbSpy).not.toHaveBeenCalled();
      } finally {
        kbSpy.mockRestore();
      }
    });

    it('skips defaultPrevented events and unmodified keys in editable controls while still forwarding Escape and Cmd shortcuts', () => {
      const pipWin: any = {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      };
      const docSpy = vi.fn();
      document.addEventListener('keydown', docSpy);

      const cleanup = startKeyboardBridge(pipWin, window);
      const handler = pipWin.addEventListener.mock.calls[0][1];
      const input = document.createElement('input');

      try {
        // defaultPrevented in PiP is respected
        const prevented = createFakeKeyboardEvent('keydown', { key: 'k', metaKey: true, isTrusted: true });
        Object.defineProperty(prevented, 'defaultPrevented', { value: true });
        handler(prevented);
        expect(docSpy).not.toHaveBeenCalled();

        // Unmodified letter typing in <input> stays inside PiP
        const typing = createFakeKeyboardEvent('keydown', { key: 'k', isTrusted: true });
        Object.defineProperty(typing, 'target', { value: input });
        handler(typing);
        expect(docSpy).not.toHaveBeenCalled();

        // Escape and Cmd+K still forward cleanly from <input>
        const esc = createFakeKeyboardEvent('keydown', { key: 'Escape', isTrusted: true });
        Object.defineProperty(esc, 'target', { value: input });
        handler(esc);

        const cmdK = createFakeKeyboardEvent('keydown', { key: 'k', metaKey: true, isTrusted: true });
        Object.defineProperty(cmdK, 'target', { value: input });
        handler(cmdK);

        expect(docSpy).toHaveBeenCalledTimes(2);
      } finally {
        document.removeEventListener('keydown', docSpy);
        cleanup();
      }
    });

    it('forwardKeyboardEvents false installs no listener', async () => {
      const pip = createPip({ forwardKeyboardEvents: false });
      await pip.open();

      const pipWin = pip.getPipWindow() as any;
      const keydownListeners = pipWin?._listeners?.['keydown'];
      expect(keydownListeners === undefined || keydownListeners.length === 0).toBe(true);

      pip.close();
    });
  });
});
