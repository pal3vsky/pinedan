# pinedan

A visual editor for danielfreder.com. Research and planning phase; see [docs/research](docs/research) and the [issues](https://github.com/pal3vsky/pinedan/issues).

## Prototype: iframe-inline

Editor shell at `/__pinedan/` with the site in a same-origin iframe. Click any block of text to edit it in place; Enter or clicking away saves, Escape cancels. Saves splice only the changed characters into the real file (parse5 source offsets + magic-string), so `git diff` shows just your edit.

- Edit / Browse: Browse lets links work so you can move between pages
- Desktop / Phone: resizes the iframe
- Undo (Cmd+Z outside a text edit): reverts the last save
- Changes: live `git diff` of the site

Only text can change: edits that add or remove markup (Enter, deleting across a line break) are refused and reverted.

```sh
bun install
bun src/cli.ts ../danielfreder.com/site    # opens http://localhost:8100/__pinedan/
bun test
```

From the site repo, once installed as a dependency: `bunx pinedan site`.
