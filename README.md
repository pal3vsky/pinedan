# pinedan

A visual editor for danielfreder.com. Research and planning phase; see [docs/research](docs/research) and the [issues](https://github.com/pal3vsky/pinedan/issues).

## Prototype: iframe-inline

Editor shell at `/__pinedan/` with the site in a same-origin iframe. Click any block of text to edit it in place; Enter or clicking away saves, Escape cancels. Saves splice only the changed characters into the real file (parse5 source offsets + magic-string), so `git diff` shows just your edit.

- Toolbar: page picker, Edit / Browse (Browse lets links work), device presets (Responsive, 1920×1080, 1366×768, 390×844, 412×924; scaled to fit), Undo, Changes (live `git diff`), Commands
- Cmd+K: command palette for everything; `?` lists shortcuts ([docs/keymap.md](docs/keymap.md))
- Clicking a block selects it; the status bar shows its breadcrumb, Esc walks up to the parent

Only text can change: edits that add or remove markup (Enter, deleting across a line break) are refused and reverted.

```sh
bun install
bun src/cli.ts ../danielfreder.com/site    # opens http://localhost:8100/__pinedan/
bun test
```

From the site repo, once installed as a dependency: `bunx pinedan site`.
