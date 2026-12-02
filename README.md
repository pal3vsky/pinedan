# pinedan

A visual editor for danielfreder.com. Research and planning phase; see [docs/research](docs/research) and the [issues](https://github.com/pal3vsky/pinedan/issues).

## Prototype: overlay

No editor shell and no iframe. Dan browses the real site at `http://localhost:8100/`, and every page gets a small floating toolbar (vanilla TS in a shadow root, built with `Bun.build` at startup and injected before `</body>`).

- **Edit / Editing** (Cmd+E): while on, click any block of text to edit it in place. Enter or clicking away saves, Escape cancels. While off, the site behaves normally and links work. The state is remembered across pages for the session.
- **Undo** (Cmd+Z outside a text edit): reverts the last save and jumps to that page
- **Changes**: a drawer with the live `git diff`

Only text can change; edits that add or remove markup are refused and reverted. Saves splice only the changed characters into the real file.

```sh
bun install
bun src/cli.ts ../danielfreder.com/site    # opens http://localhost:8100/
bun test
```

From the site repo, once installed as a dependency: `bunx pinedan site`.
