import { describe, it, expect, beforeEach, vi } from 'vitest';
import { copyStylesOnce, startStylesSync, isAllowedAttribute } from '../src/styles';
import { normalizeColorToken, syncPipDesignTokens } from '../src/theme';

describe('styles', () => {
  let pipWindow: any;

  beforeEach(() => {
    document.head.innerHTML = '';
    document.body.innerHTML = '';
    document.documentElement.className = '';
    document.documentElement.style.cssText = '';
    pipWindow = {
      document: {
        head: document.createElement('head'),
        body: document.createElement('body'),
        documentElement: document.createElement('html'),
      }
    };
  });

  it('copyStylesOnce copies existing styles', () => {
    const style = document.createElement('style');
    style.textContent = 'body { color: red; }';
    document.head.appendChild(style);

    document.documentElement.className = 'dark';

    copyStylesOnce(pipWindow);

    expect(pipWindow.document.head.innerHTML).toContain('color: red');
    expect(pipWindow.document.documentElement.className).toBe('dark');
  });

  it('startStylesSync tracks new styles', async () => {
    const cleanup = startStylesSync(pipWindow);
    
    // Add new style
    const style = document.createElement('style');
    style.textContent = 'p { margin: 0; }';
    document.head.appendChild(style);

    // Poll for the mutation observer instead of a fixed wait (fixed waits flake under load)
    await vi.waitFor(() => expect(pipWindow.document.head.innerHTML).toContain('margin: 0'));
    
    // Change style text via nodeValue to trigger characterData mutation
    if (style.firstChild) {
      style.firstChild.nodeValue = 'p { margin: 10px; }';
    }
    await vi.waitFor(() => expect(pipWindow.document.head.innerHTML).toContain('margin: 10px'));
    
    // Remove style
    document.head.removeChild(style);
    await vi.waitFor(() => expect(pipWindow.document.head.innerHTML).not.toContain('margin: 10px'));
    
    cleanup();
  });

  it('startStylesSync tracks attribute changes', async () => {
    const cleanup = startStylesSync(pipWindow);
    
    document.documentElement.setAttribute('data-theme', 'dark');
    await vi.waitFor(() => expect(pipWindow.document.documentElement.getAttribute('data-theme')).toBe('dark'));
    
    document.body.removeAttribute('data-theme'); // initially not set, just to test remove
    document.body.setAttribute('data-theme', 'light');
    await vi.waitFor(() => expect(pipWindow.document.body.getAttribute('data-theme')).toBe('light'));

    document.documentElement.removeAttribute('data-theme');
    await vi.waitFor(() => expect(pipWindow.document.documentElement.getAttribute('data-theme')).toBeNull());

    cleanup();
  });

  describe('<base href> injection', () => {
    const makeDoc = () => {
      const head = document.createElement('head');
      return {
        head,
        body: document.createElement('body'),
        documentElement: document.createElement('html'),
        createElement: (tag: string) => document.createElement(tag),
        querySelector: (sel: string) => head.querySelector(sel),
      };
    };

    it('adds one <base> pointing at the opener origin, even when both copy paths run', () => {
      const doc = makeDoc();
      copyStylesOnce({ document: doc } as any);
      const stop = startStylesSync({ document: doc } as any);

      const bases = doc.head.querySelectorAll('base');
      expect(bases.length).toBe(1);
      expect(bases[0].getAttribute('href')).toBe(`${window.location.origin}/`);
      stop();
    });

    it('skips <base> when the opener origin is opaque ("null", e.g. file:// in Electron)', () => {
      const doc = makeDoc();
      vi.stubGlobal('location', { ...window.location, origin: 'null' });
      try {
        copyStylesOnce({ document: doc } as any);
        const stop = startStylesSync({ document: doc } as any);
        expect(doc.head.querySelector('base')).toBeNull();
        stop();
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });

  describe('design token bridge & security allowlist', () => {
    it('isAllowedAttribute allowlists safe attributes and blocks on* event handlers', () => {
      expect(isAllowedAttribute('class')).toBe(true);
      expect(isAllowedAttribute('dir')).toBe(true);
      expect(isAllowedAttribute('lang')).toBe(true);
      expect(isAllowedAttribute('style')).toBe(true);
      expect(isAllowedAttribute('data-theme')).toBe(true);
      expect(isAllowedAttribute('data-custom')).toBe(true);

      // Blocked handlers (DOM-XSS vectors)
      expect(isAllowedAttribute('onclick')).toBe(false);
      expect(isAllowedAttribute('onmouseover')).toBe(false);
      expect(isAllowedAttribute('onload')).toBe(false);
      expect(isAllowedAttribute('ONCLICK')).toBe(false);
      expect(isAllowedAttribute('id')).toBe(false);
    });

    it('does not mirror disallowed on* attributes from host document', async () => {
      const cleanup = startStylesSync(pipWindow);

      document.body.setAttribute('onclick', 'alert(1)');
      document.documentElement.setAttribute('onload', 'alert(2)');

      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(pipWindow.document.body.getAttribute('onclick')).toBeNull();
      expect(pipWindow.document.documentElement.getAttribute('onload')).toBeNull();

      cleanup();
    });

    it('preserves internal data-pip-* attributes on target during attribute sync', () => {
      pipWindow.document.documentElement.setAttribute('data-pip-anchor-id', 'anchor-123');
      pipWindow.document.body.setAttribute('data-pip-window', 'true');

      copyStylesOnce(pipWindow);

      expect(pipWindow.document.documentElement.getAttribute('data-pip-anchor-id')).toBe('anchor-123');
      expect(pipWindow.document.body.getAttribute('data-pip-window')).toBe('true');
    });

    it('normalizeColorToken resolves colors and rejects CSS injection', () => {
      // Tailwind v3 bare HSL channels with percentages
      expect(normalizeColorToken('222.2 47.4% 11.2%')).toBe('hsl(222.2 47.4% 11.2%)');
      expect(normalizeColorToken('0 0% 100%')).toBe('hsl(0 0% 100%)');

      // Bare RGB triplets without percentages
      expect(normalizeColorToken('30 41 59')).toBe('rgb(30 41 59)');
      expect(normalizeColorToken('255 0 128 / 0.5')).toBe('rgb(255 0 128 / 0.5)');

      // Valid CSS colors
      expect(normalizeColorToken('#ffffff')).toBe('#ffffff');
      expect(normalizeColorToken('rgb(255, 0, 0)')).toBe('rgb(255, 0, 0)');
      expect(normalizeColorToken('oklch(0.5 0.2 240)')).toBe('oklch(0.5 0.2 240)');

      // Malicious or invalid injection attempts
      expect(normalizeColorToken('url("https://attacker.example/ping")')).toBeNull();
      expect(normalizeColorToken('red; background: url(...)')).toBeNull();
      expect(normalizeColorToken('<script>alert(1)</script>')).toBeNull();
      expect(normalizeColorToken('')).toBeNull();
      expect(normalizeColorToken(null)).toBeNull();
    });

    it('syncPipDesignTokens maps host variables and respects explicit --pip-* overrides', () => {
      const source = document.createElement('div');
      const target = document.createElement('div');
      document.body.appendChild(source);

      try {
        source.style.setProperty('--card', '0 0% 100%');
        source.style.setProperty('--primary', '#06b6d4');
        source.style.setProperty('--border', '240 5.9% 90%');

        syncPipDesignTokens(source, target);

        expect(target.style.getPropertyValue('--pip-bg')).toBe('hsl(0 0% 100%)');
        expect(target.style.getPropertyValue('--pip-accent')).toBe('#06b6d4');
        expect(target.style.getPropertyValue('--pip-border')).toBe('hsl(240 5.9% 90%)');

        // Inline override on source mirrors directly onto target
        source.style.setProperty('--pip-bg', '#123456');
        syncPipDesignTokens(source, target);
        expect(target.style.getPropertyValue('--pip-bg')).toBe('#123456');

        // When candidates are removed and no longer match, stale inline properties are cleared
        source.style.removeProperty('--primary');
        syncPipDesignTokens(source, target);
        expect(target.style.getPropertyValue('--pip-accent')).toBe('');

        // When host defines --pip-* via stylesheet class, inline property is removed so stylesheet cascades
        const styleEl = document.createElement('style');
        styleEl.textContent = '.custom-stylesheet-rule { --pip-border: #abcdef !important; }';
        document.head.appendChild(styleEl);
        source.classList.add('custom-stylesheet-rule');
        try {
          syncPipDesignTokens(source, target);
          expect(target.style.getPropertyValue('--pip-border')).toBe('');
        } finally {
          styleEl.remove();
        }
      } finally {
        source.remove();
      }
    });

    it('syncDesignTokens: false opts out of bridging', () => {
      document.documentElement.style.setProperty('--card', '0 0% 100%');
      copyStylesOnce(pipWindow, { syncDesignTokens: false });
      expect(pipWindow.document.documentElement.style.getPropertyValue('--pip-bg')).toBe('');
    });

    it('clones constructable adoptedStyleSheets across window realms and skips unreadable sheets', () => {
      const originalAdopted = (document as any).adoptedStyleSheets;
      const clonedInstances: any[] = [];
      class MockCSSStyleSheet {
        text = '';
        replaceSync(css: string) {
          this.text = css;
        }
      }

      const goodSheet = { cssRules: [{ cssText: '.foo { color: red; }' }, { cssText: '.bar { display: flex; }' }] };
      const crossOriginSheet = {
        get cssRules() {
          throw new DOMException('Cannot access rules', 'SecurityError');
        },
      };

      Object.defineProperty(document, 'adoptedStyleSheets', {
        value: [goodSheet, crossOriginSheet],
        configurable: true,
      });

      const pipDoc = {
        head: document.createElement('head'),
        body: document.createElement('body'),
        documentElement: document.createElement('html'),
        createElement: (tag: string) => document.createElement(tag),
        querySelector: () => null,
        adoptedStyleSheets: [] as any[],
      };

      const realmWin: any = {
        document: pipDoc,
        CSSStyleSheet: class extends MockCSSStyleSheet {
          constructor() {
            super();
            clonedInstances.push(this);
          }
        },
      };

      try {
        copyStylesOnce(realmWin);
        expect(clonedInstances).toHaveLength(1);
        expect(clonedInstances[0].text).toContain('.foo { color: red; }');
        expect(pipDoc.adoptedStyleSheets).toHaveLength(1);
      } finally {
        if (originalAdopted === undefined) {
          delete (document as any).adoptedStyleSheets;
        } else {
          Object.defineProperty(document, 'adoptedStyleSheets', {
            value: originalAdopted,
            configurable: true,
          });
        }
      }
    });

    it('mirrors pre-existing CSSOM rules and live insertRule/deleteRule updates (Emotion/styled-components speedy mode)', () => {
      const sourceStyle = document.createElement('style');
      document.head.appendChild(sourceStyle);

      const sourceSheet = {
        cssRules: [{ cssText: '.emotion-0 { color: cyan; }' }],
      };
      Object.defineProperty(sourceStyle, 'sheet', {
        value: sourceSheet,
        configurable: true,
      });

      const targetSheet = {
        insertRule: vi.fn(),
        deleteRule: vi.fn(),
      };

      const clonedNodes: any[] = [];
      const pipHead = document.createElement('head');
      const origAppend = pipHead.appendChild.bind(pipHead);
      pipHead.appendChild = ((node: any) => {
        if (node.nodeName === 'STYLE') {
          Object.defineProperty(node, 'sheet', { value: targetSheet, configurable: true });
          clonedNodes.push(node);
        }
        return origAppend(node);
      }) as any;

      const pipDoc = {
        head: pipHead,
        body: document.createElement('body'),
        documentElement: document.createElement('html'),
        createElement: (tag: string) => document.createElement(tag),
        querySelector: (sel: string) => pipHead.querySelector(sel),
      };

      const origProtoInsert = CSSStyleSheet.prototype.insertRule;
      const origProtoDelete = CSSStyleSheet.prototype.deleteRule;
      const baseInsertSpy = vi.fn(() => 1);
      const baseDeleteSpy = vi.fn();
      CSSStyleSheet.prototype.insertRule = baseInsertSpy as any;
      CSSStyleSheet.prototype.deleteRule = baseDeleteSpy as any;

      try {
        const stop = startStylesSync({ document: pipDoc } as any);

        // Pre-existing CSSOM rule from empty <style> is hydrated on clone
        expect(clonedNodes).toHaveLength(1);
        expect(clonedNodes[0].textContent).toContain('.emotion-0 { color: cyan; }');

        // Live insertRule / deleteRule calls on mapped sourceSheet mirror onto targetSheet
        const insertedIdx = CSSStyleSheet.prototype.insertRule.call(sourceSheet, '.emotion-1 { padding: 4px; }', 1);
        expect(insertedIdx).toBe(1);
        expect(baseInsertSpy).toHaveBeenCalledWith('.emotion-1 { padding: 4px; }', 1);
        expect(targetSheet.insertRule).toHaveBeenCalledWith('.emotion-1 { padding: 4px; }', 1);

        CSSStyleSheet.prototype.deleteRule.call(sourceSheet, 0);
        expect(baseDeleteSpy).toHaveBeenCalledWith(0);
        expect(targetSheet.deleteRule).toHaveBeenCalledWith(0);

        // Teardown restores original CSSStyleSheet.prototype methods when no active sync remains
        stop();
        expect(CSSStyleSheet.prototype.insertRule).toBe(baseInsertSpy);
        expect(CSSStyleSheet.prototype.deleteRule).toBe(baseDeleteSpy);
      } finally {
        CSSStyleSheet.prototype.insertRule = origProtoInsert;
        CSSStyleSheet.prototype.deleteRule = origProtoDelete;
      }
    });

    it('preserves pipBodyStyles and data-pip-* on attrObserver mutations and syncs dynamic <link> changes', async () => {
      pipWindow.document.documentElement.setAttribute('data-pip-theme', 'dark');

      const stop = startStylesSync(pipWindow);
      const link = document.createElement('link');
      try {
        // pipBodyStyles are applied after startStylesSync in createPip.ts
        pipWindow.document.body.style.height = '100vh';
        pipWindow.document.body.style.display = 'flex';

        document.body.style.overflow = 'hidden';
        document.documentElement.setAttribute('data-custom', 'yes');

        await vi.waitFor(() =>
          expect(pipWindow.document.documentElement.getAttribute('data-custom')).toBe('yes')
        );
        expect(pipWindow.document.body.style.height).toBe('100vh');
        expect(pipWindow.document.body.style.overflow).not.toBe('hidden');
        expect(pipWindow.document.documentElement.getAttribute('data-pip-theme')).toBeTruthy();

        link.rel = 'preload';
        link.href = '/app.css';
        document.head.appendChild(link);
        await new Promise((r) => setTimeout(r, 20));
        expect(pipWindow.document.head.querySelector('link')).toBeNull();

        link.setAttribute('rel', 'stylesheet');
        await vi.waitFor(() =>
          expect(pipWindow.document.head.querySelector('link')?.getAttribute('rel')).toBe('stylesheet')
        );
      } finally {
        stop();
        link.remove();
      }
    });

    it('mirrors CSSStyleSheet.prototype.replaceSync and leaves downstream hooks intact on teardown', () => {
      const originalAdopted = (document as any).adoptedStyleSheets;
      const proto = CSSStyleSheet.prototype as CSSStyleSheet & { replaceSync?: (css: string) => void };
      const origInsert = proto.insertRule;
      const origDelete = proto.deleteRule;
      const origReplace = proto.replaceSync;

      const targetSheet = { replaceSync: vi.fn() };
      const sourceSheet = { cssRules: [{ cssText: '.a { color: red; }' }] };
      Object.defineProperty(document, 'adoptedStyleSheets', { value: [sourceSheet], configurable: true });

      const baseReplace = vi.fn();
      proto.insertRule = vi.fn(() => 0) as any;
      proto.deleteRule = vi.fn() as any;
      proto.replaceSync = baseReplace;

      const pipDoc = {
        head: document.createElement('head'),
        body: document.createElement('body'),
        documentElement: document.createElement('html'),
        createElement: (tag: string) => document.createElement(tag),
        querySelector: () => null,
        adoptedStyleSheets: [] as any[],
      };

      const stop = startStylesSync({
        document: pipDoc,
        CSSStyleSheet: class {
          replaceSync(css: string) {
            return targetSheet.replaceSync(css);
          }
        },
      } as any);

      proto.replaceSync?.call(sourceSheet, '.a { color: blue; }');
      expect(baseReplace).toHaveBeenCalledWith('.a { color: blue; }');
      expect(targetSheet.replaceSync).toHaveBeenCalledWith('.a { color: blue; }');

      const downstreamHook = vi.fn();
      proto.replaceSync = downstreamHook;
      stop();
      expect(proto.replaceSync).toBe(downstreamHook);

      proto.insertRule = origInsert;
      proto.deleteRule = origDelete;
      proto.replaceSync = origReplace;
      if (originalAdopted === undefined) delete (document as any).adoptedStyleSheets;
      else Object.defineProperty(document, 'adoptedStyleSheets', { value: originalAdopted, configurable: true });
    });

    it('swallows CSP base-uri errors inside injectBaseHref', () => {
      const badDoc = {
        head: {
          prepend: () => {
            throw new DOMException('Refused base-uri', 'SecurityError');
          },
          appendChild: vi.fn(),
        },
        body: document.createElement('body'),
        documentElement: document.createElement('html'),
        createElement: (tag: string) => document.createElement(tag),
        querySelector: () => null,
      };
      expect(() => copyStylesOnce({ document: badDoc } as any)).not.toThrow();
    });

    it('clones open ShadowRoot adoptedStyleSheets into the PiP realm and restores originals on close', async () => {
      const { syncShadowAdoptedStyleSheets } = await import('../src/styles');

      const clonedInstances: any[] = [];
      class PipRealmCSSStyleSheet {
        text = '';
        replaceSync(css: string) {
          this.text = css;
        }
      }

      const host = document.createElement('div');
      const customEl = document.createElement('diffs-container');
      const shadow = customEl.attachShadow({ mode: 'open' });
      const openerSheet = {
        cssRules: [{ cssText: ':host { display: block; color: lime; }' }],
      } as unknown as CSSStyleSheet;
      const unreadableSheet = {
        get cssRules() {
          throw new DOMException('Cannot read rules', 'SecurityError');
        },
      } as unknown as CSSStyleSheet;

      Object.defineProperty(shadow, 'adoptedStyleSheets', {
        value: [openerSheet, unreadableSheet],
        writable: true,
        configurable: true,
      });

      // Nested shadow root inside shadow root
      const innerHost = document.createElement('div');
      const innerShadow = innerHost.attachShadow({ mode: 'open' });
      const innerOpenerSheet = {
        cssRules: [{ cssText: '.line { padding: 2px; }' }],
      } as unknown as CSSStyleSheet;
      Object.defineProperty(innerShadow, 'adoptedStyleSheets', {
        value: [innerOpenerSheet],
        writable: true,
        configurable: true,
      });
      shadow.appendChild(innerHost);
      host.appendChild(customEl);

      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const realmWin: any = {
        document: {
          head: document.createElement('head'),
          body: document.createElement('body'),
          documentElement: document.createElement('html'),
        },
        customElements: {
          get: vi.fn(() => undefined),
        },
        CSSStyleSheet: class extends PipRealmCSSStyleSheet {
          constructor() {
            super();
            clonedInstances.push(this);
          }
        },
      };

      try {
        const restore = syncShadowAdoptedStyleSheets(host, realmWin);

        expect(clonedInstances).toHaveLength(2);
        expect(clonedInstances[0].text).toContain(':host { display: block; color: lime; }');
        expect(clonedInstances[1].text).toContain('.line { padding: 2px; }');
        expect(shadow.adoptedStyleSheets).toHaveLength(1);
        expect(shadow.adoptedStyleSheets[0]).toBe(clonedInstances[0]);
        expect(innerShadow.adoptedStyleSheets).toHaveLength(1);
        expect(innerShadow.adoptedStyleSheets[0]).toBe(clonedInstances[1]);

        // Emits a single clean dev warning for unregistered custom elements
        expect(warnSpy).toHaveBeenCalledTimes(1);
        expect(warnSpy.mock.calls[0][0]).toContain('diffs-container');

        // Restores original opener sheets on dock-back
        restore();
        expect(shadow.adoptedStyleSheets).toEqual([openerSheet, unreadableSheet]);
        expect(innerShadow.adoptedStyleSheets).toEqual([innerOpenerSheet]);
      } finally {
        warnSpy.mockRestore();
      }
    });
  });

  describe('Document FontFaceSet syncing', () => {
    it('copies programmatic FontFace entries on open, skips CSS-connected throws, and mirrors live/dock-back fonts', () => {
      class MockFontFaceSet extends Set<FontFace> {
        override add(face: FontFace): this {
          if ((face as unknown as { cssConnected?: boolean }).cssConnected) {
            throw new DOMException('Cannot add CSS-connected FontFace', 'InvalidModificationError');
          }
          return super.add(face);
        }
      }

      const origFontFaceSetGlobal = (globalThis as Record<string, unknown>).FontFaceSet;
      const origDocFontsDesc = Object.getOwnPropertyDescriptor(document, 'fonts');

      const openerFonts = new MockFontFaceSet();
      const pipFonts = new MockFontFaceSet();

      const programmaticFont = { family: 'tldraw_draw' } as unknown as FontFace;
      const cssConnectedFont = { family: 'Inter', cssConnected: true } as unknown as FontFace;
      const liveOpenerFont = { family: 'tldraw_serif' } as unknown as FontFace;
      const pipOnlyFont = { family: 'tldraw_mono' } as unknown as FontFace;
      // The PiP window's own copy of the opener's `@font-face`: while the window closes, Chrome
      // no longer reports it as CSS-connected, so add() would accept it.
      const closingCssFont = { family: 'Inter' } as unknown as FontFace;

      // Seed openerFonts bypassing throw for cssConnectedFont
      Set.prototype.add.call(openerFonts, programmaticFont);
      Set.prototype.add.call(openerFonts, cssConnectedFont);

      (globalThis as Record<string, unknown>).FontFaceSet = MockFontFaceSet;
      Object.defineProperty(document, 'fonts', {
        configurable: true,
        get: () => openerFonts,
      });

      const pipDoc = {
        head: document.createElement('head'),
        body: document.createElement('body'),
        documentElement: document.createElement('html'),
        fonts: pipFonts,
        querySelector: () => null,
        createElement: (tag: string) => document.createElement(tag),
      };
      const pipWin = { document: pipDoc } as unknown as Window;

      try {
        const stop = startStylesSync(pipWin);

        // Initial sync copied programmatic font and skipped CSS-connected throw
        expect(pipFonts.has(programmaticFont)).toBe(true);
        expect(pipFonts.has(cssConnectedFont)).toBe(false);

        // Live font added to opener while PiP is open mirrors to PiP
        openerFonts.add(liveOpenerFont);
        expect(pipFonts.has(liveOpenerFont)).toBe(true);

        // Font loaded while inside PiP mirrors back to opener on teardown
        pipFonts.add(pipOnlyFont);
        pipFonts.add(closingCssFont);
        stop();
        expect(openerFonts.has(pipOnlyFont)).toBe(true);

        // ...but a font the opener already has is not added a second time
        expect(openerFonts.has(closingCssFont)).toBe(false);

        // Hook cleanly uninstalled after stop()
        const afterCloseFont = { family: 'after_close' } as unknown as FontFace;
        openerFonts.add(afterCloseFont);
        expect(pipFonts.has(afterCloseFont)).toBe(false);
      } finally {
        if (origFontFaceSetGlobal === undefined) {
          delete (globalThis as Record<string, unknown>).FontFaceSet;
        } else {
          (globalThis as Record<string, unknown>).FontFaceSet = origFontFaceSetGlobal;
        }
        if (origDocFontsDesc) {
          Object.defineProperty(document, 'fonts', origDocFontsDesc);
        } else {
          delete (document as unknown as Record<string, unknown>).fonts;
        }
      }
    });
  });
});
