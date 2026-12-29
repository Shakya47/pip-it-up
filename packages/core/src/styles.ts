import { detectInheritedTheme, syncPipDesignTokens } from './theme';

export interface StylesSyncOptions {
  syncDesignTokens?: boolean;
}

const ALLOWED_ATTRS = new Set(['class', 'dir', 'lang', 'style']);

type SheetPairMap = WeakMap<CSSStyleSheet, CSSStyleSheet>;

interface FontSession {
  openerFonts: FontFaceSet;
  pipFonts: FontFaceSet;
}

const activeCssomSessions = new Set<SheetPairMap>();
const activeFontSessions = new Set<FontSession>();
let origFontFaceSetAdd: ((font: FontFace) => FontFaceSet) | null = null;
let wrappedFontFaceSetAdd: ((font: FontFace) => FontFaceSet) | null = null;

function installFontHook(): void {
  if (origFontFaceSetAdd || typeof FontFaceSet === 'undefined' || !FontFaceSet.prototype) return;
  const proto = FontFaceSet.prototype as FontFaceSet & { add?: (font: FontFace) => FontFaceSet };
  if (typeof proto.add !== 'function') return;

  origFontFaceSetAdd = proto.add;
  wrappedFontFaceSetAdd = function (this: FontFaceSet, font: FontFace): FontFaceSet {
    const result = origFontFaceSetAdd!.call(this, font);
    for (const session of activeFontSessions) {
      if (this === session.openerFonts && session.pipFonts !== this && typeof session.pipFonts.add === 'function') {
        try {
          session.pipFonts.add(font);
        } catch {
          // CSS-connected FontFace or closed PiP document fallback
        }
      }
    }
    return result;
  };
  proto.add = wrappedFontFaceSetAdd;
}

function uninstallFontHookIfIdle(): void {
  if (activeFontSessions.size > 0 || !origFontFaceSetAdd || typeof FontFaceSet === 'undefined') return;
  const proto = FontFaceSet.prototype as FontFaceSet & { add?: (font: FontFace) => FontFaceSet };
  if (proto.add === wrappedFontFaceSetAdd) {
    proto.add = origFontFaceSetAdd;
  }
  origFontFaceSetAdd = null;
  wrappedFontFaceSetAdd = null;
}

const describeFont = (face: FontFace): string =>
  [face.family, face.weight, face.style, face.stretch, face.unicodeRange].join('|');

/**
 * Copies programmatically loaded `FontFace` entries (`document.fonts.add(new FontFace(...))`)
 * from `sourceDoc.fonts` into `targetDoc.fonts`. CSS-connected `@font-face` entries are
 * already replicated via stylesheet cloning and throw `InvalidModificationError` on `add()`,
 * which is safely ignored.
 *
 * Fonts the target already has are skipped. While a PiP window closes, Chrome no longer treats
 * its `@font-face` copies as CSS-connected, so `add()` succeeds and puts a dead duplicate in the
 * opener that wins over the working font and makes its text invisible.
 */
const syncDocumentFonts = (sourceDoc: Document, targetDoc: Document): void => {
  const sourceFonts = sourceDoc?.fonts;
  const targetFonts = targetDoc?.fonts;
  if (!sourceFonts || !targetFonts || sourceFonts === targetFonts) return;
  if (typeof targetFonts.add !== 'function') return;
  try {
    const existing = new Set(Array.from(targetFonts, describeFont));
    for (const face of Array.from(sourceFonts)) {
      if (existing.has(describeFont(face))) continue;
      try {
        targetFonts.add(face);
      } catch {
        // CSS-connected FontFace (from @font-face rule) — already synced via stylesheets
      }
    }
  } catch {
    // Non-iterable or inaccessible FontFaceSet fallback
  }
};
let origInsertRule: typeof CSSStyleSheet.prototype.insertRule | null = null;
let origDeleteRule: typeof CSSStyleSheet.prototype.deleteRule | null = null;
let origReplaceSync: ((text: string) => void) | null = null;
let origReplace: ((text: string) => Promise<CSSStyleSheet>) | null = null;
let wrappedInsertRule: typeof CSSStyleSheet.prototype.insertRule | null = null;
let wrappedDeleteRule: typeof CSSStyleSheet.prototype.deleteRule | null = null;
let wrappedReplaceSync: ((text: string) => void) | null = null;
let wrappedReplace: ((text: string) => Promise<CSSStyleSheet>) | null = null;

function installCssomHook(): void {
  if (origInsertRule || typeof CSSStyleSheet === 'undefined' || !CSSStyleSheet.prototype) return;
  const proto = CSSStyleSheet.prototype;
  if (typeof proto.insertRule !== 'function' || typeof proto.deleteRule !== 'function') return;

  origInsertRule = proto.insertRule;
  origDeleteRule = proto.deleteRule;

  wrappedInsertRule = function (this: CSSStyleSheet, rule: string, index?: number): number {
    const insertedIndex =
      index === undefined
        ? origInsertRule!.call(this, rule)
        : origInsertRule!.call(this, rule, index);

    for (const session of activeCssomSessions) {
      const targetSheet = session.get(this);
      if (targetSheet && typeof targetSheet.insertRule === 'function') {
        try {
          if (index === undefined) {
            targetSheet.insertRule(rule);
          } else {
            targetSheet.insertRule(rule, index);
          }
        } catch {
          // Cross-realm or out-of-bounds rule mirror fallback
        }
      }
    }
    return insertedIndex;
  };
  proto.insertRule = wrappedInsertRule;

  wrappedDeleteRule = function (this: CSSStyleSheet, index: number): void {
    origDeleteRule!.call(this, index);

    for (const session of activeCssomSessions) {
      const targetSheet = session.get(this);
      if (targetSheet && typeof targetSheet.deleteRule === 'function') {
        try {
          targetSheet.deleteRule(index);
        } catch {
          // Out-of-bounds or detached sheet fallback
        }
      }
    }
  };
  proto.deleteRule = wrappedDeleteRule;

  const protoAny = proto as unknown as {
    replaceSync?: (text: string) => void;
    replace?: (text: string) => Promise<CSSStyleSheet>;
  };
  if (typeof protoAny.replaceSync === 'function') {
    origReplaceSync = protoAny.replaceSync;
    wrappedReplaceSync = function (this: CSSStyleSheet, text: string): void {
      origReplaceSync!.call(this, text);
      for (const session of activeCssomSessions) {
        const targetSheet = session.get(this) as (CSSStyleSheet & { replaceSync?: (t: string) => void }) | undefined;
        try {
          targetSheet?.replaceSync?.(text);
        } catch {
          // Detached/cross-realm constructable sheet fallback
        }
      }
    };
    protoAny.replaceSync = wrappedReplaceSync;
  }

  if (typeof protoAny.replace === 'function') {
    origReplace = protoAny.replace;
    wrappedReplace = function (this: CSSStyleSheet, text: string): Promise<CSSStyleSheet> {
      const promise = origReplace!.call(this, text);
      promise.then(() => {
        for (const session of activeCssomSessions) {
          const targetSheet = session.get(this) as (CSSStyleSheet & { replace?: (t: string) => Promise<unknown>; replaceSync?: (t: string) => void }) | undefined;
          try {
            if (typeof targetSheet?.replace === 'function') {
              targetSheet.replace(text)?.catch?.(() => {});
            } else {
              targetSheet?.replaceSync?.(text);
            }
          } catch {
            // Detached/cross-realm constructable sheet fallback
          }
        }
      }).catch(() => {});
      return promise;
    };
    protoAny.replace = wrappedReplace;
  }
}

function uninstallCssomHookIfIdle(): void {
  if (activeCssomSessions.size > 0 || !origInsertRule || typeof CSSStyleSheet === 'undefined') return;
  const proto = CSSStyleSheet.prototype as CSSStyleSheet & {
    replaceSync?: (text: string) => void;
    replace?: (text: string) => Promise<CSSStyleSheet>;
  };
  if (proto.insertRule === wrappedInsertRule) {
    proto.insertRule = origInsertRule;
  }
  if (origDeleteRule && proto.deleteRule === wrappedDeleteRule) {
    proto.deleteRule = origDeleteRule;
  }
  if (origReplaceSync && proto.replaceSync === wrappedReplaceSync) {
    proto.replaceSync = origReplaceSync;
  }
  if (origReplace && proto.replace === wrappedReplace) {
    proto.replace = origReplace;
  }
  origInsertRule = null;
  origDeleteRule = null;
  origReplaceSync = null;
  origReplace = null;
  wrappedInsertRule = null;
  wrappedDeleteRule = null;
  wrappedReplaceSync = null;
  wrappedReplace = null;
}

/**
 * Mirrors rules injected purely via CSSOM (`sheet.insertRule`) when cloning an empty `<style>` tag
 * (common with Emotion and styled-components in production speedy mode).
 */
function hydrateStyleCloneFromCssom(source: Node, clone: Node): void {
  if (source.nodeName !== 'STYLE' || clone.nodeName !== 'STYLE') return;
  const sourceStyle = source as HTMLStyleElement;
  const cloneStyle = clone as HTMLStyleElement;
  try {
    const sourceSheet = sourceStyle.sheet;
    if (!sourceSheet || !sourceSheet.cssRules || sourceSheet.cssRules.length === 0) return;
    if (!sourceStyle.textContent?.trim()) {
      cloneStyle.textContent = Array.from(sourceSheet.cssRules, (r) => r.cssText).join('\n');
    }
  } catch {
    // Unreadable cssRules fallback
  }
}

function registerStyleSheetMapping(session: SheetPairMap, source: Node, clone: Node): void {
  if (source.nodeName !== 'STYLE' || clone.nodeName !== 'STYLE') return;
  try {
    const sourceSheet = (source as HTMLStyleElement).sheet;
    const targetSheet = (clone as HTMLStyleElement).sheet;
    if (sourceSheet && targetSheet) {
      session.set(sourceSheet, targetSheet);
    }
  } catch {
    // Detached sheet access fallback
  }
}

function unregisterStyleSheetMapping(session: SheetPairMap, source: Node): void {
  if (source.nodeName !== 'STYLE') return;
  try {
    const sourceSheet = (source as HTMLStyleElement).sheet;
    if (sourceSheet) {
      session.delete(sourceSheet);
    }
  } catch {
    // Detached sheet access fallback
  }
}

/**
 * Audit allowlist for mirrored root/body attributes.
 * Prevents inline event handler leakage (DOM-XSS via `onclick`, etc.) and unintended
 * clobbering when replicating host document state into the PiP window.
 */
export function isAllowedAttribute(attrName: string): boolean {
  const lower = attrName.toLowerCase();
  if (lower.startsWith('on')) return false; // Security: Never mirror event handlers
  if (ALLOWED_ATTRS.has(lower)) return true;
  if (lower.startsWith('data-')) return true; // Allows data-theme, data-mode, etc.
  return false;
}

/**
 * Adds `<base href="<opener origin>/">` to the PiP head so relative asset URLs resolve
 * against the opener (needed for `about:blank` popups). Skipped when a `<base>` already
 * exists, or when the origin is opaque: under `file://` (common in Electron) and sandboxed
 * frames `location.origin` is the string "null", which would produce `<base href="null/">`.
 */
const injectBaseHref = (pipDoc: Document) => {
  try {
    const origin = window.location?.origin;
    if (!origin || origin === 'null') return;
    if (typeof pipDoc.querySelector !== 'function' || typeof pipDoc.createElement !== 'function') return;
    if (pipDoc.querySelector('base')) return;
    const base = pipDoc.createElement('base');
    base.href = `${origin}/`;
    if (typeof pipDoc.head.prepend === 'function') {
      pipDoc.head.prepend(base);
    } else {
      pipDoc.head.appendChild(base);
    }
  } catch {
    // base-uri 'none' or Trusted Types restriction fallback
  }
};

const cloneConstructableSheets = (
  sheets: readonly CSSStyleSheet[],
  pipWindow: Window,
  session?: SheetPairMap
): CSSStyleSheet[] => {
  const PipCSSStyleSheet = (pipWindow as unknown as { CSSStyleSheet?: typeof CSSStyleSheet }).CSSStyleSheet;
  if (typeof PipCSSStyleSheet !== 'function' || sheets.length === 0) return [];
  const clonedSheets: CSSStyleSheet[] = [];
  for (const sheet of sheets) {
    try {
      const cssText = Array.from(sheet.cssRules, (r) => r.cssText).join('\n');
      const cloned = new PipCSSStyleSheet();
      cloned.replaceSync(cssText);
      clonedSheets.push(cloned);
      session?.set(sheet, cloned);
    } catch {
      // Cross-origin cssRules SecurityError or unsupported rule; skip gracefully
    }
  }
  return clonedSheets;
};

/**
 * Copies constructable stylesheets (`document.adoptedStyleSheets`) into the PiP window.
 * A CSSStyleSheet instance belongs to a single Document realm, so each sheet is cloned via
 * `new pipWindow.CSSStyleSheet()` + `replaceSync(...)`. Cross-origin or unreadable sheets
 * are skipped gracefully.
 */
const syncAdoptedStyleSheets = (openerDoc: Document, pipWindow: Window, session?: SheetPairMap) => {
  const pipDoc = pipWindow.document;
  if (!('adoptedStyleSheets' in openerDoc) || !('adoptedStyleSheets' in pipDoc)) {
    return;
  }
  try {
    const sheets = Array.from(openerDoc.adoptedStyleSheets || []);
    const clonedSheets = cloneConstructableSheets(sheets, pipWindow, session);
    if (clonedSheets.length > 0) {
      pipDoc.adoptedStyleSheets = [...(pipDoc.adoptedStyleSheets || []), ...clonedSheets];
    }
  } catch {
    // Restricted document fallback
  }
};

const isDevEnvironment = (): boolean => {
  try {
    const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
    return !proc || proc.env?.NODE_ENV !== 'production';
  } catch {
    return true;
  }
};

/**
 * Recursively traverses open `shadowRoot`s inside `root`, cloning any `adoptedStyleSheets`
 * into the PiP window's `CSSStyleSheet` realm so Shadow DOM Web Components remain styled
 * after moving across documents. Returns a restore function that reinstates the original
 * opener sheets after the subtree docks back into the opener document.
 *
 * Also checks for custom elements whose tag names are not registered in `pipWindow.customElements`
 * and emits a single dev-only warning explaining the Chromium cross-realm registry limitation.
 */
export const syncShadowAdoptedStyleSheets = (
  root: Element,
  pipWindow: Window,
  session?: SheetPairMap
): (() => void) => {
  const restorations: Array<{ shadowRoot: ShadowRoot; originalSheets: CSSStyleSheet[] }> = [];
  const unregisteredTags = new Set<string>();

  const checkCustomElement = (el: Element): void => {
    const tagName = el.tagName?.toLowerCase();
    if (!tagName || !tagName.includes('-')) return;
    try {
      const registry = pipWindow.customElements;
      if (registry && typeof registry.get === 'function' && !registry.get(tagName)) {
        unregisteredTags.add(tagName);
      }
    } catch {
      // Restricted customElements registry access fallback
    }
  };

  const walk = (node: ParentNode): void => {
    if (node instanceof Element) {
      checkCustomElement(node);
      let shadow: ShadowRoot | null = null;
      try {
        shadow = node.shadowRoot;
      } catch {
        shadow = null;
      }
      if (shadow) {
        try {
          if ('adoptedStyleSheets' in shadow) {
            const originalSheets = Array.from(shadow.adoptedStyleSheets || []);
            if (originalSheets.length > 0) {
              const clonedSheets = cloneConstructableSheets(originalSheets, pipWindow, session);
              if (clonedSheets.length > 0) {
                shadow.adoptedStyleSheets = clonedSheets;
                restorations.push({ shadowRoot: shadow, originalSheets });
              }
            }
          }
        } catch {
          // Closed/restricted shadowRoot or unsupported constructable stylesheets fallback
        }
        walk(shadow);
      }
    }

    const children = node.children;
    if (!children) return;
    for (let i = 0; i < children.length; i++) {
      walk(children[i]);
    }
  };

  try {
    walk(root);
  } catch {
    // Detached or restricted subtree fallback
  }

  if (unregisteredTags.size > 0 && isDevEnvironment()) {
    console.warn(
      `[pip-it-up] Detected custom element(s) not registered in the PiP window (${Array.from(unregisteredTags).join(', ')}). Chromium does not allow sharing custom element registries across documents; open Shadow DOM adoptedStyleSheets were migrated, but newly created or upgraded custom elements in the PiP window may not initialize.`
    );
  }

  return () => {
    for (let i = restorations.length - 1; i >= 0; i--) {
      const { shadowRoot, originalSheets } = restorations[i];
      try {
        shadowRoot.adoptedStyleSheets = originalSheets;
        if (session) {
          for (const sheet of originalSheets) {
            session.delete(sheet);
          }
        }
      } catch {
        // Detached shadowRoot or cross-realm restore fallback
      }
    }
    restorations.length = 0;
  };
};

/**
 * Clones every `link[rel="stylesheet"]` and `style` from the opener into the PiP document.
 *
 * REQUIRED: without this the PiP window renders unstyled. It cannot be disabled without
 * breaking core functionality (MAINTENANCE_GUIDE Section 6).
 *
 * Consequence 1 — external CSS is fetched TWICE, once per document. For an authenticated or
 * private-CDN stylesheet the PiP fetch may fail silently, producing an unstyled PiP window
 * with no error. Workaround: `copyStyles: 'once'` plus pre-inlined critical CSS.
 *
 * Consequence 2 — cloned `style` text is replicated verbatim. Any attacker-influenced CSS in
 * the opener reaches the PiP document too. That is an opener-side problem, but style sync
 * widens its blast radius to a second document.
 *
 * The head MutationObserver watches `subtree: true, characterData: true` so every CSS-in-JS
 * rule append is replicated; that is intentional and load-bearing for Tailwind and Emotion.
 * The requestAnimationFrame batching in scheduleTextUpdate is what keeps it cheap. Do not
 * remove the batching.
 */
const mirrorStyleNode = (
  source: Node,
  pipHead: HTMLHeadElement,
  nodeMap?: WeakMap<Node, Node>,
  sheetSession?: SheetPairMap
) => {
  if (nodeMap?.get(source)) return;
  const clone = source.cloneNode(true);
  hydrateStyleCloneFromCssom(source, clone);
  nodeMap?.set(source, clone);
  pipHead.appendChild(clone);
  if (sheetSession) {
    registerStyleSheetMapping(sheetSession, source, clone);
  }
};

const syncInitialStyles = (
  openerDoc: Document,
  pipWindow: Window,
  options?: StylesSyncOptions,
  nodeMap?: WeakMap<Node, Node>,
  sheetSession?: SheetPairMap
) => {
  const pipDoc = pipWindow.document;

  if (pipDoc.head) {
    injectBaseHref(pipDoc);
    const stylesheets = Array.from(openerDoc.querySelectorAll('link[rel="stylesheet"], style'));
    for (const sheet of stylesheets) {
      mirrorStyleNode(sheet, pipDoc.head, nodeMap, sheetSession);
    }
  }

  syncAdoptedStyleSheets(openerDoc, pipWindow, sheetSession);
  syncDocumentFonts(openerDoc, pipDoc);

  if (pipDoc.documentElement && openerDoc.documentElement) {
    syncAttrs(openerDoc.documentElement, pipDoc.documentElement);
    if (options?.syncDesignTokens !== false) {
      syncPipDesignTokens(openerDoc.documentElement, pipDoc.documentElement);
    }
  }
  if (pipDoc.body && openerDoc.body) {
    syncAttrs(openerDoc.body, pipDoc.body, { skipStyle: true });
  }
};

export const copyStylesOnce = (pipWindow: Window, options?: StylesSyncOptions) => {
  syncInitialStyles(window.document, pipWindow, options);
};

const syncAttrs = (source: HTMLElement, target: HTMLElement, opts?: { skipStyle?: boolean }) => {
  const skipStyle = opts?.skipStyle === true;
  // 1. Sync allowed attributes present on source
  for (const attr of Array.from(source.attributes)) {
    if (skipStyle && attr.name.toLowerCase() === 'style') continue;
    if (isAllowedAttribute(attr.name)) {
      target.setAttribute(attr.name, attr.value);
    }
  }
  // 2. Remove allowed attributes present on target that are absent on source
  for (const attr of Array.from(target.attributes)) {
    const lower = attr.name.toLowerCase();
    if (skipStyle && lower === 'style') continue;
    if (
      isAllowedAttribute(attr.name) &&
      !lower.startsWith('data-pip-') &&
      !source.hasAttribute(attr.name)
    ) {
      target.removeAttribute(attr.name);
    }
  }
  // 3. Mirror className
  if (source.hasAttribute('class')) {
    target.className = source.className;
  } else {
    target.removeAttribute('class');
  }
  // 4. Stamped data-pip-theme on documentElement
  if (target.tagName === 'HTML' || target === target.ownerDocument?.documentElement) {
    const theme = detectInheritedTheme(source.ownerDocument);
    target.setAttribute('data-pip-theme', theme);
  }
};

// See copyStylesOnce JSDoc above for style copying invariants, Consequence 1 (fetch twice), and Consequence 2 (CSS replication).
// packages/core/src/styles.ts — observers are not listeners; signature unchanged (DEF-401 §2, §4.8).
export const startStylesSync = (pipWindow: Window, options?: StylesSyncOptions): (() => void) => {
  const pipDoc = pipWindow.document;
  const openerDoc = window.document;
  const nodeMap = new WeakMap<Node, Node>();
  const sheetSession: SheetPairMap = new WeakMap();

  activeCssomSessions.add(sheetSession);
  installCssomHook();

  const fontSession: FontSession | null =
    openerDoc.fonts && pipDoc.fonts
      ? { openerFonts: openerDoc.fonts, pipFonts: pipDoc.fonts }
      : null;
  if (fontSession) {
    activeFontSessions.add(fontSession);
    installFontHook();
  }

  syncInitialStyles(openerDoc, pipWindow, options, nodeMap, sheetSession);

  // Schedule on the visible PiP window when possible so background-tab throttling in the
  // opener doesn't stall live CSS-in-JS updates.
  const rafWin = typeof pipWindow.requestAnimationFrame === 'function' ? pipWindow : window;
  const pendingTextUpdates = new Map<Node, Node>();
  let pendingRafId: number | null = null;

  const flushTextUpdates = () => {
    pendingRafId = null;
    for (const [source, clone] of pendingTextUpdates) {
      if (!source.isConnected || !clone.parentNode) continue;
      clone.textContent = source.textContent;
      hydrateStyleCloneFromCssom(source, clone);
      registerStyleSheetMapping(sheetSession, source, clone);
    }
    pendingTextUpdates.clear();
  };

  const scheduleTextUpdate = (sourceStyle: Node, clone: Node) => {
    pendingTextUpdates.set(sourceStyle, clone);
    if (pendingRafId === null) {
      pendingRafId = rafWin.requestAnimationFrame(flushTextUpdates);
    }
  };

  const syncStyleAncestor = (target: Node) => {
    let current: Node | null = target;
    while (current && current.nodeName !== 'STYLE') {
      current = current.parentNode;
    }
    if (current) {
      const clone = nodeMap.get(current);
      if (clone) {
        scheduleTextUpdate(current, clone);
      }
    }
  };

  const removeMirroredNode = (node: Node) => {
    unregisterStyleSheetMapping(sheetSession, node);
    const clone = nodeMap.get(node);
    if (clone) {
      clone.parentNode?.removeChild(clone);
      nodeMap.delete(node);
    }
    pendingTextUpdates.delete(node);
  };

  const headObserver = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === 'childList') {
        for (const node of Array.from(mutation.addedNodes)) {
          if (node.nodeName === 'STYLE' || (node.nodeName === 'LINK' && (node as HTMLLinkElement).rel === 'stylesheet')) {
            mirrorStyleNode(node, pipDoc.head, nodeMap, sheetSession);
          }
        }
        for (const node of Array.from(mutation.removedNodes)) {
          removeMirroredNode(node);
        }

        // Sync text node child updates within observed STYLE elements (e.g. CSS-in-JS rule appends)
        syncStyleAncestor(mutation.target);
      } else if (mutation.type === 'characterData') {
        syncStyleAncestor(mutation.target);
      } else if (mutation.type === 'attributes' && mutation.target.nodeName === 'LINK') {
        const link = mutation.target as HTMLLinkElement;
        if (link.rel === 'stylesheet') {
          const clone = nodeMap.get(link) as Element | undefined;
          if (!clone) {
            mirrorStyleNode(link, pipDoc.head, nodeMap, sheetSession);
          } else if (mutation.attributeName) {
            const val = link.getAttribute(mutation.attributeName);
            if (val === null) clone.removeAttribute(mutation.attributeName);
            else clone.setAttribute(mutation.attributeName, val);
          }
        } else if (mutation.attributeName === 'rel') {
          removeMirroredNode(link);
        }
      }
    }
  });

  headObserver.observe(openerDoc.head, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['rel', 'href', 'media', 'disabled'],
  });

  const attrObserver = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === 'attributes') {
        const source = mutation.target as HTMLElement;
        const attrName = mutation.attributeName;
        if (
          !attrName ||
          attrName.toLowerCase().startsWith('data-pip-') ||
          !isAllowedAttribute(attrName)
        ) {
          continue;
        }
        // Preserve pipBodyStyles on pipDoc.body (host modals often toggle body.style.overflow).
        if (source === openerDoc.body && attrName === 'style') continue;

        let target: HTMLElement | null = null;
        if (source === openerDoc.documentElement) target = pipDoc.documentElement;
        else if (source === openerDoc.body) target = pipDoc.body;
        if (target) {
          const val = source.getAttribute(attrName);
          if (val === null) {
            target.removeAttribute(attrName);
          } else {
            target.setAttribute(attrName, val);
          }
          if (attrName === 'class') {
            target.className = source.className;
          }
          if (pipDoc.documentElement) {
            pipDoc.documentElement.setAttribute('data-pip-theme', detectInheritedTheme(openerDoc));
            if (options?.syncDesignTokens !== false && openerDoc.documentElement) {
              syncPipDesignTokens(openerDoc.documentElement, pipDoc.documentElement);
            }
          }
        }
      }
    }
  });

  attrObserver.observe(openerDoc.documentElement, { attributes: true });
  attrObserver.observe(openerDoc.body, { attributes: true });

  return () => {
    // Leak vector L12: observers, CSSOM hook registration, and pending-update map must be released.
    headObserver.disconnect();
    attrObserver.disconnect();
    activeCssomSessions.delete(sheetSession);
    uninstallCssomHookIfIdle();
    if (fontSession) {
      activeFontSessions.delete(fontSession);
      uninstallFontHookIfIdle();
      // Mirror any programmatic fonts loaded while inside PiP back to the opener before close.
      syncDocumentFonts(pipDoc, openerDoc);
    }
    if (pendingRafId !== null) {
      rafWin.cancelAnimationFrame(pendingRafId);
      pendingRafId = null;
    }
    pendingTextUpdates.clear();
  };
};
