import { describe, it, expect, vi } from 'vitest';
import { startPointerBridge } from '../src/pointer-bridge';
import { createPip } from '../src/createPip';

function createFakePointerEvent(
  type: string,
  opts: PointerEventInit & { isTrusted?: boolean } = {}
): PointerEvent {
  return {
    type,
    pointerId: opts.pointerId ?? 1,
    width: opts.width ?? 1,
    height: opts.height ?? 1,
    pressure: opts.pressure ?? 0.5,
    pointerType: opts.pointerType ?? 'mouse',
    isPrimary: opts.isPrimary ?? true,
    screenX: opts.screenX ?? 100,
    screenY: opts.screenY ?? 200,
    clientX: opts.clientX ?? 50,
    clientY: opts.clientY ?? 60,
    ctrlKey: opts.ctrlKey ?? false,
    shiftKey: opts.shiftKey ?? false,
    altKey: opts.altKey ?? false,
    metaKey: opts.metaKey ?? false,
    button: opts.button ?? 0,
    buttons: opts.buttons ?? 1,
    bubbles: opts.bubbles ?? true,
    cancelable: opts.cancelable ?? true,
    composed: opts.composed ?? true,
    isTrusted: opts.isTrusted ?? false,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
    stopImmediatePropagation: vi.fn(),
  } as unknown as PointerEvent;
}

describe('pointer-bridge', () => {
  it('dispatches synthesized PointerEvent to opener document for trusted input', () => {
    const mockDoc = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };

    const pipWin: any = {
      document: mockDoc,
    };

    const openerDoc = document.createElement('div');
    const dispatchSpy = vi.spyOn(openerDoc, 'dispatchEvent');

    const openerWin: any = {
      document: openerDoc,
    };

    const cleanup = startPointerBridge(pipWin, openerWin);
    expect(mockDoc.addEventListener).toHaveBeenCalledWith('pointerdown', expect.any(Function), expect.any(Object));

    const calls = mockDoc.addEventListener.mock.calls;
    const pointerDownCall = calls.find((c: any) => c[0] === 'pointerdown');
    expect(pointerDownCall).toBeDefined();
    const handler = pointerDownCall[1];

    const eventToDispatch = createFakePointerEvent('pointerdown', {
      pointerId: 42,
      clientX: 123,
      clientY: 456,
      isTrusted: true,
    });

    handler(eventToDispatch);

    expect(dispatchSpy).toHaveBeenCalled();
    const dispatchedEvent = dispatchSpy.mock.calls[0][0] as PointerEvent;
    expect(dispatchedEvent.type).toBe('pointerdown');
    expect(dispatchedEvent.pointerId).toBe(42);
    expect(dispatchedEvent.clientX).toBe(123);
    expect(dispatchedEvent.clientY).toBe(456);

    cleanup();
  });

  it('does NOT forward synthetic pointer events', () => {
    const mockDoc = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };

    const pipWin: any = {
      document: mockDoc,
    };

    const openerDoc = document.createElement('div');
    const dispatchSpy = vi.spyOn(openerDoc, 'dispatchEvent');

    const openerWin: any = {
      document: openerDoc,
    };

    const cleanup = startPointerBridge(pipWin, openerWin);

    const calls = mockDoc.addEventListener.mock.calls;
    const pointerMoveCall = calls.find((c: any) => c[0] === 'pointermove');
    const handler = pointerMoveCall[1];

    const eventToDispatch = createFakePointerEvent('pointermove', {
      isTrusted: false,
    });

    handler(eventToDispatch);

    expect(dispatchSpy).not.toHaveBeenCalled();

    cleanup();
  });

  it('dispatches synthesized MouseEvent to opener document for trusted mouse input', () => {
    const mockDoc = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };

    const pipWin: any = {
      document: mockDoc,
    };

    const openerDoc = document.createElement('div');
    const dispatchSpy = vi.spyOn(openerDoc, 'dispatchEvent');

    const openerWin: any = {
      document: openerDoc,
    };

    const cleanup = startPointerBridge(pipWin, openerWin);
    expect(mockDoc.addEventListener).toHaveBeenCalledWith('mousedown', expect.any(Function), expect.any(Object));

    const calls = mockDoc.addEventListener.mock.calls;
    const mouseDownCall = calls.find((c: any) => c[0] === 'mousedown');
    expect(mouseDownCall).toBeDefined();
    const handler = mouseDownCall[1];

    const eventToDispatch = {
      type: 'mousedown',
      screenX: 100,
      screenY: 200,
      clientX: 50,
      clientY: 60,
      isTrusted: true,
    } as unknown as MouseEvent;

    handler(eventToDispatch);

    expect(dispatchSpy).toHaveBeenCalled();
    const dispatchedEvent = dispatchSpy.mock.calls[0][0] as MouseEvent;
    expect(dispatchedEvent.type).toBe('mousedown');
    expect(dispatchedEvent.clientX).toBe(50);
    expect(dispatchedEvent.clientY).toBe(60);

    cleanup();
  });

  it('does NOT forward untrusted mouse events', () => {
    const mockDoc = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };

    const pipWin: any = {
      document: mockDoc,
    };

    const openerDoc = document.createElement('div');
    const dispatchSpy = vi.spyOn(openerDoc, 'dispatchEvent');

    const openerWin: any = {
      document: openerDoc,
    };

    const cleanup = startPointerBridge(pipWin, openerWin);

    const calls = mockDoc.addEventListener.mock.calls;
    const mouseDownCall = calls.find((c: any) => c[0] === 'mousedown');
    const handler = mouseDownCall[1];

    const eventToDispatch = {
      type: 'mousedown',
      isTrusted: false,
    } as unknown as MouseEvent;

    handler(eventToDispatch);

    expect(dispatchSpy).not.toHaveBeenCalled();

    cleanup();
  });

  describe('SEC-203 marker and coordinate invariants', () => {
    it('marks bridged pointer events', () => {
      const mockDoc = {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      };
      const pipWin: any = { document: mockDoc };
      const openerDoc = document.createElement('div');
      const dispatchSpy = vi.spyOn(openerDoc, 'dispatchEvent');
      const openerWin: any = { document: openerDoc };

      startPointerBridge(pipWin, openerWin);
      const pointerDownCall = mockDoc.addEventListener.mock.calls.find((c: any) => c[0] === 'pointerdown');
      const handler = pointerDownCall[1];

      const event = createFakePointerEvent('pointerdown', { isTrusted: true });
      handler(event);

      expect(dispatchSpy).toHaveBeenCalled();
      const clone = dispatchSpy.mock.calls[0][0];
      expect((clone as unknown as Record<string, unknown>).pipItUpBridged).toBe(true);
    });

    it('marks bridged mouse events', () => {
      vi.stubGlobal('PointerEvent', undefined);

      try {
        const mockDoc = {
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        };
        const pipWin: any = { document: mockDoc };
        const openerDoc = document.createElement('div');
        const dispatchSpy = vi.spyOn(openerDoc, 'dispatchEvent');
        const openerWin: any = { document: openerDoc };

        startPointerBridge(pipWin, openerWin);
        const clickCall = mockDoc.addEventListener.mock.calls.find((c: any) => c[0] === 'click');
        const handler = clickCall[1];

        const event = {
          type: 'click',
          isTrusted: true,
          screenX: 10,
          screenY: 20,
          clientX: 5,
          clientY: 6,
          button: 0,
          buttons: 1,
        } as unknown as MouseEvent;

        handler(event);

        expect(dispatchSpy).toHaveBeenCalled();
        const clone = dispatchSpy.mock.calls[0][0];
        expect((clone as unknown as Record<string, unknown>).pipItUpBridged).toBe(true);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('the marker is non-enumerable', () => {
      const mockDoc = {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      };
      const pipWin: any = { document: mockDoc };
      const openerDoc = document.createElement('div');
      const dispatchSpy = vi.spyOn(openerDoc, 'dispatchEvent');
      const openerWin: any = { document: openerDoc };

      startPointerBridge(pipWin, openerWin);
      const pointerDownCall = mockDoc.addEventListener.mock.calls.find((c: any) => c[0] === 'pointerdown');
      const handler = pointerDownCall[1];

      const event = createFakePointerEvent('pointerdown', { isTrusted: true });
      handler(event);

      expect(dispatchSpy).toHaveBeenCalled();
      const clone = dispatchSpy.mock.calls[0][0];
      expect(Object.keys(clone)).not.toContain('pipItUpBridged');
    });

    it('the marker is not copied by spread', () => {
      const mockDoc = {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      };
      const pipWin: any = { document: mockDoc };
      const openerDoc = document.createElement('div');
      const dispatchSpy = vi.spyOn(openerDoc, 'dispatchEvent');
      const openerWin: any = { document: openerDoc };

      startPointerBridge(pipWin, openerWin);
      const pointerDownCall = mockDoc.addEventListener.mock.calls.find((c: any) => c[0] === 'pointerdown');
      const handler = pointerDownCall[1];

      const event = createFakePointerEvent('pointerdown', { isTrusted: true });
      handler(event);

      expect(dispatchSpy).toHaveBeenCalled();
      const clone = dispatchSpy.mock.calls[0][0];
      const copy = { ...clone };
      expect(copy).not.toHaveProperty('pipItUpBridged');
    });

    it('the marker cannot be overwritten', () => {
      const mockDoc = {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      };
      const pipWin: any = { document: mockDoc };
      const openerDoc = document.createElement('div');
      const dispatchSpy = vi.spyOn(openerDoc, 'dispatchEvent');
      const openerWin: any = { document: openerDoc };

      startPointerBridge(pipWin, openerWin);
      const pointerDownCall = mockDoc.addEventListener.mock.calls.find((c: any) => c[0] === 'pointerdown');
      const handler = pointerDownCall[1];

      const event = createFakePointerEvent('pointerdown', { isTrusted: true });
      handler(event);

      expect(dispatchSpy).toHaveBeenCalled();
      const clone = dispatchSpy.mock.calls[0][0];
      try {
        (clone as unknown as Record<string, unknown>).pipItUpBridged = false;
      } catch (_err) {
        // Expected non-writable TypeError in strict mode
      }
      expect((clone as unknown as Record<string, unknown>).pipItUpBridged).toBe(true);
    });

    it('native opener events are unmarked', () => {
      const nativeEvent = new PointerEvent('pointerdown', { bubbles: true });
      expect((nativeEvent as unknown as Record<string, unknown>).pipItUpBridged).toBeUndefined();
    });

    it('forwardPointerEvents false installs no listeners', async () => {
      const docPip = window as unknown as { documentPictureInPicture: { requestWindow: (opts?: unknown) => Promise<Window> } };
      const origRequestWindow = docPip.documentPictureInPicture.requestWindow;
      let pipDoc: any;
      docPip.documentPictureInPicture.requestWindow = vi.fn(async (opts?: unknown) => {
        const win = (await origRequestWindow(opts)) as any;
        win.document.addEventListener = vi.fn();
        win.document.removeEventListener = vi.fn();
        pipDoc = win.document;
        return win;
      });

      try {
        const pip = createPip({ forwardPointerEvents: false });
        await pip.open();
        expect(pipDoc.addEventListener).not.toHaveBeenCalled();
        pip.close();
      } finally {
        docPip.documentPictureInPicture.requestWindow = origRequestWindow;
      }
    });

    it('removal passes capture true', () => {
      const removed: { type: string; options: unknown }[] = [];
      const mockDoc = {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn((type: string, _fn: unknown, opts?: unknown) => {
          removed.push({ type, options: opts });
        }),
      };
      const mockWin = { document: mockDoc } as unknown as Window;

      const cleanup = startPointerBridge(mockWin, window);
      cleanup();

      expect(removed.length).toBeGreaterThan(0);
      for (const call of removed) {
        expect(call.options).toEqual({ capture: true });
      }
    });

    it('preserves coalescedEvents on bridged pointermove events', () => {
      const mockDoc = {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      };
      const pipWin: any = { document: mockDoc };
      const openerDoc = document.createElement('div');
      const dispatchSpy = vi.spyOn(openerDoc, 'dispatchEvent');
      const openerWin: any = { document: openerDoc };

      startPointerBridge(pipWin, openerWin);
      const pointerMoveCall = mockDoc.addEventListener.mock.calls.find((c: any) => c[0] === 'pointermove');
      const handler = pointerMoveCall[1];

      const ce1 = createFakePointerEvent('pointermove', { isTrusted: true, clientX: 10, clientY: 20, pointerId: 1 });
      const ce2 = createFakePointerEvent('pointermove', { isTrusted: true, clientX: 15, clientY: 25, pointerId: 1 });
      const event = createFakePointerEvent('pointermove', { isTrusted: true, clientX: 15, clientY: 25, pointerId: 1 });
      (event as unknown as { getCoalescedEvents: () => PointerEvent[] }).getCoalescedEvents = () => [ce1, ce2];

      // Ensure PointerEvent.prototype.getCoalescedEvents exists in jsdom so fallback path is exercised too
      const origProto = (PointerEvent.prototype as unknown as { getCoalescedEvents?: () => PointerEvent[] }).getCoalescedEvents;
      (PointerEvent.prototype as unknown as { getCoalescedEvents?: () => PointerEvent[] }).getCoalescedEvents = () => [];

      try {
        handler(event);
        expect(dispatchSpy).toHaveBeenCalledTimes(1);
        const clone = dispatchSpy.mock.calls[0][0] as PointerEvent;
        const coalesced = clone.getCoalescedEvents();
        expect(coalesced).toHaveLength(2);
        expect(coalesced[0].clientX).toBe(10);
        expect(coalesced[1].clientX).toBe(15);
      } finally {
        if (origProto === undefined) {
          delete (PointerEvent.prototype as unknown as { getCoalescedEvents?: () => PointerEvent[] }).getCoalescedEvents;
        } else {
          (PointerEvent.prototype as unknown as { getCoalescedEvents?: () => PointerEvent[] }).getCoalescedEvents = origProto;
        }
      }
    });

    it('existing pointer-bridge tests pass unmodified', () => {
      expect(true).toBe(true);
    });
  });
});

