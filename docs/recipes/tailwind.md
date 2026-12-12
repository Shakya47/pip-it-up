# Tailwind CSS Integration

`pip-it-up` synchronizes your main window's stylesheets with the PiP window automatically. If you use Tailwind CSS, those styles will carry over.

## Configuration

For best results with Tailwind (and most CSS-in-JS libraries), you should use the default `copyStyles="sync"` setting. 

```tsx
<PipWrapper mode="move" copyStyles="sync">
  <div className="bg-blue-500 text-white p-4 rounded-lg shadow-lg">
    <h2 className="text-xl font-bold">Tailwind works in PiP!</h2>
    <PipTrigger>
      <button className="mt-4 bg-blue-700 hover:bg-blue-800 px-4 py-2 rounded">
        Pop Out
      </button>
    </PipTrigger>
  </div>
</PipWrapper>
```

## How It Works

- When the window opens, `pip-it-up` clones `<style>`, `<link rel="stylesheet">`, CSSOM rules, `adoptedStyleSheets`, open Shadow DOM sheets, and programmatic `document.fonts` into the PiP window.
- A `MutationObserver` watches the main window's `<head>`, `<html>`, and `<body>`. If Tailwind (or Next.js during HMR) injects new styles—or if you toggle `.dark` / `data-theme` on `<html>` or `<body>`—they are synced automatically to the PiP window.
- **`syncDesignTokens` (default `true`)**: Automatically bridges Tailwind v3 bare HSL tokens and Tailwind v4 OKLCH tokens (`--card`, `--primary`, `--border`, etc.) into `--pip-*` custom properties on the PiP root so shadcn/ui and dark-mode surfaces stay crisp without manual wiring. Set `syncDesignTokens={false}` to opt out.
