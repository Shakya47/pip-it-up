import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createPip } from '../src/createPip';
import { isElectron } from '../src/support';
import { registerPipItUpWindowHandler } from '../src/electron';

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
  });
});
