# pinedan

A visual editor for plain-HTML static sites, built for [danielfreder.com](https://danielfreder.com). The HTML files are the source of truth: every edit, including structural ones, is spliced into the real file, so `git diff` shows only what changed. No database, no JSON sidecar, no build step for the site.

## Use

```sh
bun add -d github:pal3vsky/pinedan#v0.1.0

bunx pinedan site                     # edit ./site at http://localhost:8100/__pinedan/
bunx pinedan new my-site --name "Me"  # start a blank site (index.html, site.css, site.js, theme.css)
bunx pinedan adopt site --plan        # preview converting existing pages into blocks
bunx pinedan adopt site               # convert them (add --drop-legacy-css to remove old stylesheets)
bunx pinedan update-kit site          # refresh site.css / site.js from this version (never touches theme.css)
```

`PORT=8200` changes the port; `--no-open` skips opening the browser.

## What the editor does

- **Text:** click any text and type in place. Rich text (bold, italic, underline, links, headings, lists, line breaks) via Tiptap; untouched text never changes in the file.
- **Blocks:** sections, text, images, galleries (any number of photos, 2–4 columns), embeds, grids up to 3×3, spacers, dividers. Insert with the "+" between blocks or `I`; move with drag, Alt+↑/↓, right-click → Move to…, or `M`; duplicate `D`; delete `Del`; align left/center/right; resize the header by dragging its bottom edge.
- **Pages and tabs:** tabs are the site's pages and stay in sync on every page; add, rename, reorder, remove. Pages that aren't tabs are created separately.
- **Media:** drop images onto the page or paste them (resized, iPhone HEIC supported, stored in the repo); paste a YouTube / Vimeo / SoundCloud / Bandcamp / any link to embed it.
- **Theme:** colours, fonts, page width and spacing, written to `theme.css`.
- **Publish:** check → commit → push from a button, with plain-language errors; "Get latest" when GitHub has newer changes.
- **Undo** for everything, including multi-file changes. Device presets: responsive, 1920×1080, 1366×768, iPhone 16e (390×844), Pixel 9 (412×924).
- **Published sites** get a lightbox: click an image, ←/→ through its gallery, Esc closes.

Keys: Cmd+K command palette, Cmd+/ (or the ? button) lists every shortcut. See [docs/keymap.md](docs/keymap.md). The footer's helper zone describes whatever is under the mouse.

## Docs

- [docs/blocks.md](docs/blocks.md): the block vocabulary (`data-block` markup), kit CSS, theme tokens, lightbox
- [docs/keymap.md](docs/keymap.md): every shortcut
- [docs/plan.md](docs/plan.md): the build plan and decisions
- [docs/research](docs/research): Pinegrow, pretext and tech-stack research

## Develop

```sh
bun install
bun src/cli.ts ../danielfreder.com/site
bun test               # unit tests with coverage
bun run e2e:all        # every browser suite against fresh copies of the site (uses system Chrome)
bunx -p typescript tsc --noEmit -p .
```

Stack: Bun, TypeScript, Preact + signals for the editor shell, parse5 + magic-string for source-preserving HTML edits, Tiptap for rich text, Lucide icons, pragmatic-drag-and-drop.
