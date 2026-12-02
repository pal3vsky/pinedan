# pinedan

A visual editor for danielfreder.com. Research and planning phase; see [docs/research](docs/research) and the [issues](https://github.com/pal3vsky/pinedan/issues).

## Prototype: content-panel

Editor shell at `/__pinedan/` with the site in a same-origin iframe and a form panel on the right, like Pinegrow 10's Content workspace. Nothing on the page is edited directly: click something and change it in the panel.

- **Text**: one field per piece of text, with chips showing what it sits inside (`a`, `strong`, `u`…). Typing previews live, and leaving the field saves.
- **Links**: the href of every link inside the selection
- **Image**: alt text, plus "Replace image…", a filterable picker over every image in the site. It writes a relative path and also updates the wrapping `<a href>` when that link pointed at the old image.
- **Video**: paste any YouTube URL (watch, youtu.be, shorts, embed) and the embed id is swapped in place. Also edits the title.
- Esc selects the surrounding block. Undo (Cmd+Z) reverts the last save; multi-attribute changes undo as one step.
- Edit / Browse, Desktop / Phone, and Changes (live `git diff`) are the same as iframe-inline.

Saves splice only the changed characters into the real file (parse5 source offsets + magic-string).

```sh
bun install
bun src/cli.ts ../danielfreder.com/site    # opens http://localhost:8100/__pinedan/
bun test
```

From the site repo, once installed as a dependency: `bunx pinedan site`.
