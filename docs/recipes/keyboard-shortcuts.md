# Keyboard Shortcuts

Keys pressed inside the Picture-in-Picture window happen in a different document, so they never reach
listeners on your page by themselves. pip-it-up forwards them for you: `forwardKeyboardEvents` is **on
by default**, so shortcuts registered on `window`, `document` (for example `hotkeys-js`, `tinykeys`,
or `mousetrap`), and `document.body` keep working while the user types in the PiP window.

## Usage

Nothing to configure:

```tsx
<PipWrapper>
  <div>
    <h2>Press Cmd+K!</h2>
    <PipTrigger>Pop Out</PipTrigger>
  </div>
</PipWrapper>
```

Turn it off with `forwardKeyboardEvents={false}` (React) or `forwardKeyboardEvents: false` (core) if
keys should stay inside the PiP window.

## How It Works

- pip-it-up listens for `keydown` and `keyup` on the PiP **window**.
- For each real (trusted, un-cancelled) key event it dispatches a bubbling copy (same `key`, `code`, modifiers,
  `repeat`, `pipItUpBridged: true`) on `document.body` (falling back to `document` / `window`), so
  listeners on `body`, `document`, and `window` all receive it.
- Unmodified typing inside PiP `<input>`, `<textarea>`, `<select>`, and `contentEditable` fields stays inside
  the PiP window so typing doesn't fire host single-key shortcuts; `Escape` and modifier combos (`Cmd`/`Ctrl`/`Alt`)
  still forward cleanly.
- Synthetic events dispatched inside the PiP window are never forwarded (`isTrusted` filter).
- If any listener calls `preventDefault()` on the forwarded copy (for example a Cmd+S save shortcut),
  the original key in the PiP window is cancelled too, so the browser's own action (the Save dialog)
  doesn't run.
