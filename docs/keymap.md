# Keymap

pinedan binds as few keys as possible so it never fights the browser, the OS or extensions. The only editor modifier chords are the palette (Cmd+K), the shortcut list (Cmd+/) and undo; everything else is a single key that only fires when you are not typing.

Keys are handled in both the editor shell and the site iframe, so they work wherever focus is.

| Keys | Does | When |
|---|---|---|
| Cmd+K / Ctrl+K | Open or close the command palette | always, even mid-edit (the edit is saved) |
| Cmd+/ / Ctrl+/ | Show every keyboard shortcut (also the ? button, top right) | always |
| Cmd+Z / Ctrl+Z | Undo the last saved edit | not typing; inside a text edit the browser's own undo runs |
| Esc | Select the parent block; from `body`, deselect | not typing; inside a text edit the first Esc cancels the edit and keeps the text block selected, the next Esc selects its parent |
| E | Toggle edit / browse | not typing |
| I | Insert a block after the selection (opens the insert menu) | not typing, block pages |
| D | Duplicate the selected block | not typing |
| M | Move the selected block: the next click in the page says where it goes (Esc cancels) | not typing |
| Delete / Backspace | Delete the selected block; the toast offers Undo | not typing |
| Alt+↑ / Alt+↓ (⌥↑ / ⌥↓) | Move the selected block up / down among its siblings | not typing |
| 1 | Device: Responsive | not typing |
| 2 | Device: Desktop 16:9 (1920×1080) | not typing |
| 3 | Device: Laptop (1366×768) | not typing |
| 4 | Device: iPhone 16e (390×844) | not typing |
| 5 | Device: Pixel 9 (412×924) | not typing |
| ? | Show the shortcut list | not typing |

"Typing" means focus is in an input, textarea, select or contenteditable element. A key the focused editor already handled (Tiptap's Esc, Enter in a single paragraph) never also runs the editor command, even though the edit has closed by the time the key reaches the shell.

Clicking text selects the whole text block (the container of its paragraphs, headings and lists) and edits it in place; the selection ring stays on it during and after the edit.

Inside the palette: type to filter, Up / Down to move, Enter to run, Esc to close.

Inside a text edit (rich text, Tiptap): Cmd+B bold, Cmd+I italic, Cmd+U underline, Shift+Enter line break, Enter new paragraph (in a single paragraph Enter saves), clicking outside saves, Esc cancels, Cmd+Z / Cmd+Shift+Z undo and redo typing. These are the editor library's standard text shortcuts, active only while editing text.

The footer's middle section is the helper zone: hovering any control or block says what it is and what clicking does.

Block keys act on the block around the selection (a paragraph in a text block acts on the text block), so after clicking text press Esc once to leave the edit, then I, D, Delete or Alt+↑/↓.

Header, footer and `main` stay in place: move, duplicate and delete refuse them.

Right-click any block (or an image, even in old markup) for its menu: Move to…, move up/down, duplicate, insert below, grid size, select parent, align, delete. Move to… is the easy way to get an image out of one block and into another: pick it, then click the spot.

Mouse only, no keys: the + between blocks inserts there; "+ Section" at a section edge adds a section; drag a block to reorder it (drop line shows where); drag the bar on the header's bottom edge to resize it, double-click to reset.

No redo: the server keeps an undo stack only, so Cmd+Shift+Z is left to the browser.

## Adding keys

`src/ui/keymap.ts` maps a key event to a command id (`keyCommand`); the command itself lives in the registry (`registerCommand` in `src/ui/commands.ts`). Add a row (with its group) to `keymap` there so it appears in the shortcut list, and to this file. Do not add Cmd/Ctrl+letter chords.
