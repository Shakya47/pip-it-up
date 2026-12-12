import './global.d.ts';

export type FallbackMode = "new-tab" | "none" | ((ctx: { contentEl?: HTMLElement; originEl?: HTMLElement; resolvedOptions: PipOptions }) => (() => void) | void);
export type DomMode = "move" | "clone" | "portal";
export type CopyStylesMode = "once" | "sync";
export type PipTransport = "auto" | "document-pip" | "electron-window" | "video-pip";
export type ActivePipTransport = "document-pip" | "electron-window" | "video-pip" | "custom";
export type PipLayoutMode = "fluid" | "fit-content";

export interface PipElectronOptions {
  dragHeader?: boolean;
  dragHeaderTitle?: string;
  /**
   * Automatically resize the Electron popup to match its content via `ResizeObserver`.
   * Defaults to `false` when explicit `width`/`height` or `layout: 'fluid'` is set, and
   * `true` when no dimensions are provided.
   */
  autoSize?: boolean;
}

export interface PipOptions {
  id?: string;
  width?: number;
  height?: number;
  /**
   * Measure the target/origin element's bounding rect right before opening and preserve its
   * docked aspect ratio while clamping proportionally to `screen.availWidth * maxScreenRatio`
   * and `screen.availHeight * maxScreenRatio` (minimum `320x240`).
   * Automatically enabled when `layout: 'fluid'` is set without explicit `width`/`height`
   * unless `matchOriginSize: false` is passed.
   */
  matchOriginSize?: boolean;
  /**
   * Maximum fraction of `screen.availWidth` / `screen.availHeight` used when `matchOriginSize`
   * clamps the PiP window dimensions. Default `0.85`.
   */
  maxScreenRatio?: number;
  /**
   * Controls how content sizes inside the PiP window:
   * - `'fluid'`: fills the window viewport as a flex column (`100vh`) so nested `h-full`
   *   and `overflow-y-auto` containers scroll without window resize jitter.
   * - `'fit-content'`: shrink-wraps Electron popups to natural content size.
   * When omitted, explicit `width`/`height` uses `'fluid'` while un-sized Electron popups
   * auto-fit content.
   */
  layout?: PipLayoutMode;
  transport?: PipTransport;
  electron?: PipElectronOptions;
  preferInitialWindowPlacement?: boolean;
  disallowReturnToOpener?: boolean;
  fixedSize?: boolean;
  copyStyles?: CopyStylesMode;
  /**
   * Automatically bridge host design tokens (e.g. Tailwind v3 bare HSL channels or
   * Tailwind v4 OKLCH tokens like `--card`, `--primary`, `--border`) into `--pip-*`
   * custom properties on the PiP document root. Prevents CSS computed-value invalidation (IACVT)
   * which produces transparent backgrounds in Tailwind v3 + shadcn/ui projects.
   * Enabled by default; set to `false` to opt out.
   */
  syncDesignTokens?: boolean;
  mode?: DomMode;
  fallback?: FallbackMode;
  /**
   * The URL to open in a new tab when `fallback: 'new-tab'` is used.
   *
   * **Security:** This value is validated at runtime — only `http:` and `https:`
   * protocols are allowed (see fallback.ts). However, consumers should still
   * avoid passing unsanitized user input directly, as open-redirect vectors
   * remain possible with valid HTTP URLs.
   */
  fallbackUrl?: string;
  forceFallback?: boolean;
  disableVideoPip?: boolean;
  reserveSpace?: boolean;
  centerInPip?: boolean;
  /**
   * Custom CSS styles applied to the PiP window's `<body>` element via
   * `Object.assign(pipWindow.document.body.style, ...)`. Pass `false` to
   * skip all body styling (including the library's default resets).
   *
   * **Security — trusted input only:** These values are written directly to
   * `CSSStyleDeclaration` without sanitization. Never pass user-supplied or
   * untrusted data here. While modern browsers ignore most malicious CSS
   * (e.g., `expression()`, `behavior: url(...)`), older engines may execute
   * script-bearing values. Always construct these styles from application code.
   */
  pipBodyStyles?: Partial<CSSStyleDeclaration> | false;
  /**
   * Forward `keydown` and `keyup` from the PiP window to the opener `window` so existing
   * keyboard shortcuts keep working while the user is focused in the PiP. Default `true`.
   *
   * **Security:** only user-initiated keystrokes are forwarded; synthetic `dispatchEvent`
   * calls inside the PiP window are ignored (`isTrusted` filter).
   *
   * **Privacy:** forwarded keystrokes carry full key identity (`key`, `code`, and all
   * modifiers) and are visible to EVERY `keydown` listener on the opener `window`, including
   * analytics, hotkey libraries, and session-replay scripts. Set this to `false` when the PiP
   * subtree contains credential, payment, or otherwise sensitive inputs.
   */
  forwardKeyboardEvents?: boolean;
  /**
   * Forward pointer and mouse events from the PiP window to the opener so opener-level gesture
   * and dismissal logic can observe that an interaction happened. Default `true`.
   *
   * **Security:** only user-initiated events are forwarded (`isTrusted` filter).
   *
   * **Coordinates are PiP-viewport relative and MUST NOT be used for opener hit-testing.**
   * A click at (20, 20) in the PiP arrives as (20, 20) in the opener's viewport, which is a
   * different element entirely. The bridge exists so the opener can learn THAT an interaction
   * happened, not WHERE in the opener. Every bridged event carries a non-enumerable
   * `pipItUpBridged: true` marker; guard coordinate-sensitive handlers with it, or set this
   * option to `false`.
   */
  forwardPointerEvents?: boolean;
  restoreScroll?: boolean;
  restoreFocus?: boolean;
  onBeforeOpen?: () => boolean | Promise<boolean>;
  onOpen?: (pipWindow: Window) => void;
  onPipWindowReady?: (pipWindow: Window) => void;
  onClose?: () => void;
  onError?: (err: Error) => void;
}

export interface PipState {
  isOpen: boolean;
  /**
   * Will `open()` actually do something for THIS instance, in this browser? Not a browser-level
   * capability flag (use `isSupported()` for that). `true` when Document Picture-in-Picture is
   * available (and `forceFallback` is off), when the automatic video fallback applies (the content
   * holds exactly one `<video>`, `disableVideoPip` is off, and a video PiP API exists), or when a
   * usable `fallback` is configured: a function, or `'new-tab'` with a valid http(s) `fallbackUrl`.
   * Recomputed on every `setDefaultElements` / element registration and on `updateOptions`.
   */
  isSupported: boolean;
  pipWindow: Window | null;
  /**
   * The active or resolved transport servicing this PiP instance.
   */
  transport?: ActivePipTransport;
}

/**
 * `code` on the errors core itself rejects `open()` with. Errors raised by the browser (for
 * example `NotAllowedError` without a user gesture) or thrown by your callbacks pass through
 * unchanged and carry no `code`.
 *
 * - `ERR_OPEN_ABORTED` — `close()` or `destroy()` ran while `open()` was still pending
 *   (`onBeforeOpen`, `requestWindow`, or the video PiP request). Any window that arrives late is
 *   closed. `name` is `'AbortError'`; `onError` is NOT called, because the caller asked for it.
 * - `ERR_WINDOW_CLOSED` — the PiP window was already closed when `requestWindow` resolved.
 * - `ERR_INVALID_FALLBACK` — `fallback: 'new-tab'` with a missing or disallowed `fallbackUrl`.
 */
export type PipOpenErrorCode = 'ERR_OPEN_ABORTED' | 'ERR_WINDOW_CLOSED' | 'ERR_INVALID_FALLBACK';

/** Called synchronously at the top of `close()`, before `pipWindow.close()` and before `cleanup()`. */
export type PipTeardownHook = (pipWindow: Window | null) => void;

export interface PipInstance {
  id: string;
  /**
   * Opens the PiP window (or the configured fallback). Rejects on failure, after reporting the
   * error to `onError` (except `ERR_OPEN_ABORTED`, see `PipOpenErrorCode`). Resolves without
   * opening when already open or opening, when `onBeforeOpen` returns `false`, and when nothing
   * can open and `fallback` is `'none'` (`state.isSupported` is `false` in that case).
   *
   * `elements` overrides the default slots for this session only: `originEl` given here is where
   * move mode restores the content on close. With no origin at all, the content goes back to the
   * parent it had when the window opened.
   */
  open: (elements?: { contentEl?: HTMLElement; originEl?: HTMLElement }) => Promise<void>;
  close: () => void;
  toggle: (elements?: { contentEl?: HTMLElement; originEl?: HTMLElement }) => Promise<void>;
  isOpen: () => boolean;
  getPipWindow: () => Window | null;
  subscribe: (fn: () => void) => () => void;
  getState: () => PipState;
  setDefaultElements: (elements: Partial<PipElements>) => void;
  updateOptions: (options: PipOptions) => void;
  destroy: () => void;

  /** Tri-state slot registration returning a compare-and-clear handle. */
  registerElements: (patch: ElementPatch) => ElementRegistration;
  /** Referentially-stable accessor for the merged slot state. Safe as a useSyncExternalStore snapshot. */
  getDefaultElements: () => PipElements;
  /** Subscribe to slot changes only. Narrower than `subscribe`, which fires on all state changes. */
  subscribeElements: (fn: () => void) => () => void;

  /**
   * Register a hook run synchronously at the very top of `close()`, LIFO, before
   * `pipWindow.close()` and before `cleanup()`. Intended for DOM repatriation that must
   * complete while the PiP document is still alive.
   * Hooks are error-isolated: a throwing hook is reported via `console.error` and the
   * remaining hooks still run.
   * @returns an unregister function. Idempotent.
   */
  registerTeardown: (fn: PipTeardownHook) => () => void;

  /**
   * Aborted by `destroy()`. Pass to `addEventListener` for leak-proof lifetime binding:
   * the browser removes signal-bound listeners atomically, even if a disposer throws first.
   */
  readonly signal: AbortSignal;
  /** `true` after `destroy()`. Every mutating method is inert afterwards. */
  readonly destroyed: boolean;
}

export interface ElementRegistration {
  /** `true` once `release()` has run. Further `update()` calls are inert. */
  readonly released: boolean;
  /** Re-point one or more slots owned by this registration. Tri-state per ElementPatch. */
  update(patch: ElementPatch): void;
  /** Compare-and-clear: vacate only the slots this registration still owns. Idempotent. */
  release(): void;
}

/** Named DOM slots tracked by a PipInstance. */
export type ElementSlot = 'contentEl' | 'originEl';

/** Fully-resolved slot state. An absent key means the slot is unclaimed. */
export interface PipElements {
  contentEl?: HTMLElement;
  originEl?: HTMLElement;
}

/**
 * Tri-state slot patch.
 * - absent key or `undefined` — no opinion; leave the slot exactly as it is.
 * - `null`                    — explicitly vacate the slot.
 * - `HTMLElement`             — claim the slot.
 */
export type ElementPatch = {
  [K in ElementSlot]?: HTMLElement | null | undefined;
};


/** Outcome of one automatic Picture-in-Picture attempt. See `createAutoPip`. */
export type AutoPipResult =
  | {
      ok: true;
      /**
       * `'gesture'` — a transient user activation was still live and paid for the call.
       * `'browser'` — no activation was live, so the browser granted PiP on its own (an
       * auto-PiP-eligible origin invoking the Media Session action).
       */
      grantedBy: 'gesture' | 'browser';
    }
  | {
      ok: false;
      error: Error;
      /**
       * Whether a transient user activation was live when the attempt was made. `false` with a
       * `NotAllowedError` is the expected outcome for an untouched page; `true` means the
       * gesture was accepted and the failure came from somewhere else.
       */
      hadActivation: boolean;
    };

export interface AutoPipOptions {
  /** Guard evaluated at attempt time. Return `false` to skip. Default: always attempt. */
  when?: () => boolean;
  /** Reports every attempt's outcome, including expected rejections. */
  onResult?: (result: AutoPipResult) => void;
  /**
   * Also register the `enterpictureinpicture` Media Session action, letting the browser trigger
   * PiP itself on eligible origins with no user gesture. Only meaningful while media is
   * playing, and there is one Media Session per document, so enable it from a single owner.
   * Default `false`.
   */
  mediaSession?: boolean;
  /**
   * Stops listening when aborted, as an alternative to calling the returned disposer. Chain an
   * existing lifetime here — a `PipInstance`'s destroy signal, for instance — instead of
   * tracking the disposer separately.
   */
  signal?: AbortSignal;
}
