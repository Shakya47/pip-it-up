import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createPip } from '../src/createPip';
import { isElectron } from '../src/support';
import { registerPipItUpWindowHandler, handlePipItUpWindowOpen, attachPipItUpWindowHooks, isPipItUpPopup } from '../src/electron';

describe('Electron transport & helper', () => {
  const originalUserAgent = navigator.userAgent;

  afterEach(() => {
    Object.defineProperty(navigator, 'userAgent', {
      value: originalUserAgent,
      configurable: true,
    });
    delete (window as any).process;
  });

  describe('isElectron detection', () => {
    it('detects Electron via userAgent', () => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Electron/28.0.0 Safari/537.36',
        configurable: true,
      });
      expect(isElectron()).toBe(true);
    });

    it('detects Electron via process.versions.electron', () => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
        configurable: true,
      });
      (window as any).process = {
        versions: { electron: '28.0.0' },
      };
      expect(isElectron()).toBe(true);
    });

    it('returns false in normal browser', () => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
        configurable: true,
      });
      delete (window as any).process;
      expect(isElectron()).toBe(false);
    });
  });

  describe('registerPipItUpWindowHandler', () => {
    it('allows pip-it-up popup windows and sets frameless/alwaysOnTop', () => {
      let handler: any = null;
      const mockWebContents = {
        setWindowOpenHandler: vi.fn((fn) => {
          handler = fn;
        }),
      };

      registerPipItUpWindowHandler(mockWebContents, { frame: false });
      expect(mockWebContents.setWindowOpenHandler).toHaveBeenCalled();

      const allowResult = handler({
        url: 'about:blank',
        frameName: 'pip-it-up-instance-1',
        features: 'popup=yes,pipitup=true',
      });
      expect(allowResult.action).toBe('allow');
      expect(allowResult.overrideBrowserWindowOptions).toMatchObject({
        alwaysOnTop: true,
        frame: false,
        skipTaskbar: true,
      });

      // Non-pip popups (OAuth, target="_blank") keep Electron's default behavior.
      const otherResult = handler({
        url: 'https://accounts.example.com/oauth',
        frameName: '',
        features: '',
      });
      expect(otherResult.action).toBe('allow');
      expect(otherResult.overrideBrowserWindowOptions).toBeUndefined();
    });

    it('applies alwaysOnTopLevel only to pip-it-up popups', () => {
      const listeners: Record<string, (...a: any[]) => void> = {};
      const wc = {
        setWindowOpenHandler: vi.fn(),
        on: vi.fn((evt: string, fn: (...a: any[]) => void) => {
          listeners[evt] = fn;
        }),
      };
      registerPipItUpWindowHandler(wc, { alwaysOnTopLevel: 'screen-saver' });

      const pipChild = { setAlwaysOnTop: vi.fn() };
      listeners['did-create-window'](pipChild, { url: 'about:blank', frameName: 'pip-it-up-x', features: '' });
      expect(pipChild.setAlwaysOnTop).toHaveBeenCalledWith(true, 'screen-saver');

      const otherChild = { setAlwaysOnTop: vi.fn() };
      listeners['did-create-window'](otherChild, { url: 'https://example.com', frameName: '', features: '' });
      expect(otherChild.setAlwaysOnTop).not.toHaveBeenCalled();
    });
  });

  describe('createPip with transport: electron-window', () => {
    it('opens popup window and injects drag protection & drag bar', async () => {
      const mockDoc = {
        createElement: (tag: string) => document.createElement(tag),
        querySelector: () => null,
        head: document.createElement('head'),
        body: document.createElement('body'),
        documentElement: document.createElement('html'),
      };

      const mockPopup: any = new EventTarget();
      mockPopup.document = mockDoc;
      mockPopup.closed = false;
      mockPopup.close = vi.fn(() => {
        mockPopup.closed = true;
      });
      mockPopup.resizeTo = vi.fn();
      mockPopup.outerWidth = 600;
      mockPopup.innerWidth = 600;
      mockPopup.outerHeight = 400;
      mockPopup.innerHeight = 400;

      const openSpy = vi.spyOn(window, 'open').mockReturnValue(mockPopup);

      const contentEl = document.createElement('div');
      contentEl.textContent = 'Hello in Electron PiP';

      const pip = createPip({
        transport: 'electron-window',
        electron: { dragHeaderTitle: 'My Test HUD' },
      });

      expect(pip.getState().transport).toBe('electron-window');

      await pip.open({ contentEl });

      expect(openSpy).toHaveBeenCalledWith(
        'about:blank',
        expect.stringMatching(/^pip-it-up-/),
        expect.stringContaining('pipitup=true')
      );

      expect(pip.isOpen()).toBe(true);
      expect(pip.getState().transport).toBe('electron-window');

      // Check drag bar was injected
      const dragHeader = mockDoc.body.querySelector('[data-pip-drag-header]');
      expect(dragHeader).toBeTruthy();
      expect(dragHeader?.textContent).toContain('My Test HUD');

      // Check drag protection style was injected
      const protectionStyle = mockDoc.head.querySelector('[data-pip-drag-protection]');
      expect(protectionStyle).toBeTruthy();

      // Check deterministic attributes
      expect(mockDoc.documentElement.getAttribute('data-pip-state')).toBe('open');
      expect(mockDoc.documentElement.getAttribute('data-pip-transport')).toBe('electron-window');

      pip.close();
      expect(pip.isOpen()).toBe(false);
      expect(mockPopup.close).toHaveBeenCalled();

      openSpy.mockRestore();
    });
  });

  const makePopup = () => {
    const mockDoc = {
      createElement: (tag: string) => document.createElement(tag),
      querySelector: () => null,
      head: document.createElement('head'),
      body: document.createElement('body'),
      documentElement: document.createElement('html'),
    };
    const popup: any = new EventTarget();
    popup.document = mockDoc;
    popup.closed = false;
    popup.close = vi.fn(() => {
      popup.closed = true;
    });
    popup.resizeTo = vi.fn();
    popup.outerWidth = 600;
    popup.innerWidth = 600;
    popup.outerHeight = 400;
    popup.innerHeight = 400;
    return { popup, mockDoc };
  };

  describe('electron-window review fixes', () => {
    const observed: Element[] = [];
    const OriginalRO = (globalThis as any).ResizeObserver;

    beforeEach(() => {
      observed.length = 0;
      (globalThis as any).ResizeObserver = class {
        constructor(_cb: unknown) {}
        observe(el: Element) {
          observed.push(el);
        }
        disconnect() {}
      };
    });

    afterEach(() => {
      (globalThis as any).ResizeObserver = OriginalRO;
      vi.restoreAllMocks();
    });

    it('renders the close glyph as text, not HTML', async () => {
      const { popup, mockDoc } = makePopup();
      vi.spyOn(window, 'open').mockReturnValue(popup);
      const pip = createPip({ transport: 'electron-window' });
      await pip.open({ contentEl: document.createElement('div') });

      const closeBtn = mockDoc.body.querySelector('[data-pip-drag-close]');
      expect(closeBtn?.textContent).toBe('\u00d7');
      expect(closeBtn?.children.length).toBe(0);
      pip.close();
    });

    it('auto-sizes against contentEl', async () => {
      const { popup } = makePopup();
      vi.spyOn(window, 'open').mockReturnValue(popup);
      const contentEl = document.createElement('div');
      const pip = createPip({ transport: 'electron-window' });
      await pip.open({ contentEl });

      // Observes the fit-content wrapper the content is mounted into, not contentEl itself.
      expect(observed).toHaveLength(1);
      expect(observed[0].getAttribute('data-pip-fit-content')).toBe('true');
      expect(observed[0].firstElementChild).toBe(contentEl);
      pip.close();
      // Content goes back and the wrapper is gone.
      expect(observed[0].isConnected).toBe(false);
    });

    it('reports a blocked popup as ERR_WINDOW_CLOSED (public error union unchanged)', async () => {
      vi.spyOn(window, 'open').mockReturnValue(null);
      const pip = createPip({ transport: 'electron-window' });
      await expect(pip.open({ contentEl: document.createElement('div') })).rejects.toMatchObject({
        code: 'ERR_WINDOW_CLOSED',
      });
    });

    it('respects an explicit non-electron transport inside Electron', () => {
      Object.defineProperty(navigator, 'userAgent', { value: 'Electron/28.0.0', configurable: true });
      expect(createPip({ transport: 'video-pip' }).getState().transport).not.toBe('electron-window');
      expect(createPip({ transport: 'document-pip' }).getState().transport).toBe('document-pip');
      expect(createPip({ transport: 'auto' }).getState().transport).toBe('electron-window');
      expect(createPip().getState().transport).toBe('electron-window');
    });

    it('stamps data-pip-* including data-pip-theme on the origin element', async () => {
      const { popup } = makePopup();
      vi.spyOn(window, 'open').mockReturnValue(popup);
      const originEl = document.createElement('div');
      const contentEl = document.createElement('div');
      originEl.appendChild(contentEl);
      document.body.appendChild(originEl);
      const pip = createPip({ transport: 'electron-window' });
      pip.setDefaultElements({ originEl, contentEl });
      await pip.open();

      expect(originEl.getAttribute('data-pip-state')).toBe('open');
      expect(originEl.getAttribute('data-pip-transport')).toBe('electron-window');
      expect(['light', 'dark']).toContain(originEl.getAttribute('data-pip-theme'));
      pip.close();
      expect(originEl.getAttribute('data-pip-state')).toBe('closed');
      originEl.remove();
    });

    it('never observes the popup body (would grow the window every tick)', async () => {
      const { popup, mockDoc } = makePopup();
      vi.spyOn(window, 'open').mockReturnValue(popup);
      const pip = createPip({ transport: 'electron-window' });
      await pip.open();

      expect(observed).not.toContain(mockDoc.body);
      pip.close();
    });

    it('supports composable handlePipItUpWindowOpen, backgroundColor, fallback, and macOS full-screen workspaces', () => {
      const pipDetails = { url: 'about:blank', frameName: 'pip-it-up-thread-1', features: 'popup=yes,pipitup=true' };
      const externalDetails = { url: 'https://github.com/pingdotgg/t3code', frameName: '', features: '' };

      expect(isPipItUpPopup(pipDetails)).toBe(true);
      expect(isPipItUpPopup(externalDetails)).toBe(false);

      const pipRes = handlePipItUpWindowOpen(pipDetails, { backgroundColor: '#09090b' });
      expect(pipRes).toMatchObject({
        action: 'allow',
        overrideBrowserWindowOptions: {
          alwaysOnTop: true,
          frame: false,
          backgroundColor: '#09090b',
        },
      });
      expect(handlePipItUpWindowOpen(externalDetails)).toBeNull();

      let handler: any = null;
      const listeners: Record<string, (...a: any[]) => void> = {};
      const wc = {
        setWindowOpenHandler: vi.fn((fn) => { handler = fn; }),
        on: vi.fn((evt: string, fn: (...a: any[]) => void) => { listeners[evt] = fn; }),
      };

      const fallbackSpy = vi.fn(() => ({ action: 'deny' as const }));
      registerPipItUpWindowHandler(wc, {
        alwaysOnTopLevel: 'floating',
        backgroundColor: '#09090b',
        fallback: fallbackSpy,
      });

      expect(handler(externalDetails)).toEqual({ action: 'deny' });
      expect(fallbackSpy).toHaveBeenCalledWith(externalDetails);

      const pipChild = { setAlwaysOnTop: vi.fn(), setVisibleOnAllWorkspaces: vi.fn() };
      listeners['did-create-window'](pipChild, pipDetails);
      expect(pipChild.setAlwaysOnTop).toHaveBeenCalledWith(true, 'floating');
      expect(pipChild.setVisibleOnAllWorkspaces).toHaveBeenCalledWith(true, {
        visibleOnFullScreen: true,
        skipTransformProcessType: true,
      });

      const listeners2: Record<string, (...a: any[]) => void> = {};
      attachPipItUpWindowHooks(
        { on: (evt: string, fn: (...a: any[]) => void) => { listeners2[evt] = fn; } },
        { visibleOnAllWorkspaces: false }
      );
      const noSpaceChild = { setAlwaysOnTop: vi.fn(), setVisibleOnAllWorkspaces: vi.fn() };
      listeners2['did-create-window'](noSpaceChild, pipDetails);
      expect(noSpaceChild.setVisibleOnAllWorkspaces).not.toHaveBeenCalled();
    });

    it('uses fluid flex layout without fit-content ResizeObserver when explicit dimensions or layout="fluid" are passed', async () => {
      const { popup, mockDoc } = makePopup();
      vi.spyOn(window, 'open').mockReturnValue(popup);
      const contentEl = document.createElement('div');
      const pip = createPip({ transport: 'electron-window', width: 420, height: 580 });
      await pip.open({ contentEl });

      expect(observed).toHaveLength(0);
      const fluidRoot = mockDoc.body.querySelector('[data-pip-fluid-root]');
      expect(fluidRoot).toBeTruthy();
      expect(fluidRoot?.firstElementChild).toBe(contentEl);
      expect(mockDoc.body.style.display).toBe('flex');
      expect(mockDoc.body.style.flexDirection).toBe('column');
      expect(mockDoc.body.style.height).toBe('100vh');

      pip.close();
      expect(fluidRoot?.isConnected).toBe(false);
    });

    it('attaches did-create-window only once per webContents, stacks centerInPip below dragHeader, and avoids locking fluid move-mode content size', async () => {
      const wc = { on: vi.fn(), setWindowOpenHandler: vi.fn() };
      registerPipItUpWindowHandler(wc);
      registerPipItUpWindowHandler(wc);
      attachPipItUpWindowHooks(wc);
      expect(wc.on).toHaveBeenCalledTimes(1);

      const { popup, mockDoc } = makePopup();
      vi.spyOn(window, 'open').mockReturnValue(popup);
      const originEl = document.createElement('div');
      const contentEl = document.createElement('div');
      contentEl.getBoundingClientRect = () => ({ width: 320, height: 180 } as DOMRect);
      originEl.appendChild(contentEl);
      document.body.appendChild(originEl);

      const pip = createPip({ transport: 'electron-window', width: 500, height: 500, mode: 'move', centerInPip: true });
      await pip.open({ contentEl, originEl });

      expect(mockDoc.body.style.flexDirection).toBe('column');
      expect(contentEl.style.width).toBe('');
      expect(contentEl.style.height).toBe('');
      expect(originEl.style.width).toBe('320px');

      pip.close();
      originEl.remove();
    });

    it('defers popup show and runs setVisibleOnAllWorkspaces and setAlwaysOnTop strictly before showInactive on macOS', () => {
      const origProcess = (globalThis as any).process;
      (globalThis as any).process = { ...(origProcess ?? {}), platform: 'darwin' };
      try {
        const pipDetails = { url: 'about:blank', frameName: 'pip-it-up-space-1', features: 'popup=yes,pipitup=true' };
        let handler: any = null;
        const listeners: Record<string, (...a: any[]) => void> = {};
        const wc = {
          setWindowOpenHandler: vi.fn((fn) => { handler = fn; }),
          on: vi.fn((evt: string, fn: (...a: any[]) => void) => { listeners[evt] = fn; }),
        };

        registerPipItUpWindowHandler(wc);

        const openResult = handler(pipDetails);
        expect(openResult.action).toBe('allow');
        expect(openResult.overrideBrowserWindowOptions.show).toBe(false);
        expect(openResult.overrideBrowserWindowOptions.type).toBe('panel');

        const callOrder: string[] = [];
        const child = {
          setVisibleOnAllWorkspaces: vi.fn(() => { callOrder.push('setVisibleOnAllWorkspaces'); }),
          setAlwaysOnTop: vi.fn(() => { callOrder.push('setAlwaysOnTop'); }),
          showInactive: vi.fn(() => { callOrder.push('showInactive'); }),
          show: vi.fn(() => { callOrder.push('show'); }),
        };

        listeners['did-create-window'](child, pipDetails);

        expect(child.setVisibleOnAllWorkspaces).toHaveBeenCalledWith(true, {
          visibleOnFullScreen: true,
          skipTransformProcessType: true,
        });
        expect(child.setAlwaysOnTop).toHaveBeenCalledWith(true, 'screen-saver');
        expect(child.showInactive).toHaveBeenCalledTimes(1);
        expect(child.show).not.toHaveBeenCalled();
        expect(callOrder).toEqual(['setVisibleOnAllWorkspaces', 'setAlwaysOnTop', 'showInactive']);

        // Falls back to show() when showInactive is unavailable
        const fallbackOrder: string[] = [];
        const fallbackChild = {
          setVisibleOnAllWorkspaces: vi.fn(() => { fallbackOrder.push('setVisibleOnAllWorkspaces'); }),
          setAlwaysOnTop: vi.fn(() => { fallbackOrder.push('setAlwaysOnTop'); }),
          show: vi.fn(() => { fallbackOrder.push('show'); }),
        };
        listeners['did-create-window'](fallbackChild, pipDetails);
        expect(fallbackChild.show).toHaveBeenCalledTimes(1);
        expect(fallbackOrder).toEqual(['setVisibleOnAllWorkspaces', 'setAlwaysOnTop', 'show']);
      } finally {
        if (origProcess === undefined) {
          delete (globalThis as any).process;
        } else {
          (globalThis as any).process = origProcess;
        }
      }
    });

    it('does not strand hidden windows in standalone handlePipItUpWindowOpen without attachPipItUpWindowHooks', () => {
      const pipDetails = { url: 'about:blank', frameName: 'pip-it-up-standalone', features: 'popup=yes,pipitup=true' };

      // Standalone default leaves show unset (Electron default true)
      const standalone = handlePipItUpWindowOpen(pipDetails);
      expect(standalone?.action).toBe('allow');
      expect(standalone?.overrideBrowserWindowOptions?.show).toBeUndefined();

      // Explicit deferShow: true sets show: false for composable usage paired with attachPipItUpWindowHooks
      const composed = handlePipItUpWindowOpen(pipDetails, { deferShow: true });
      expect(composed?.overrideBrowserWindowOptions?.show).toBe(false);

      // Explicit deferShow: false in registerPipItUpWindowHandler skips show: false and showInactive()
      let handler: any = null;
      const listeners: Record<string, (...a: any[]) => void> = {};
      const wc = {
        setWindowOpenHandler: vi.fn((fn) => { handler = fn; }),
        on: vi.fn((evt: string, fn: (...a: any[]) => void) => { listeners[evt] = fn; }),
      };
      registerPipItUpWindowHandler(wc, { deferShow: false });
      expect(handler(pipDetails).overrideBrowserWindowOptions.show).toBeUndefined();

      const child = {
        setVisibleOnAllWorkspaces: vi.fn(),
        setAlwaysOnTop: vi.fn(),
        showInactive: vi.fn(),
      };
      listeners['did-create-window'](child, pipDetails);
      expect(child.showInactive).not.toHaveBeenCalled();
    });
  });
});
